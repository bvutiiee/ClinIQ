"""CliniQ backend — Speaker Diarization & Voice Profiling.

Sub-window diarization within each chunk + atomic Mongo speaker allocation +
word-level Whisper alignment + PDF report export.
"""
from __future__ import annotations

import logging
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional, Tuple

import numpy as np
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.responses import Response
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, ConfigDict, Field
from pymongo import ReturnDocument
from starlette.middleware.cors import CORSMiddleware

from services.audio_utils import decode_audio_chunk
from services.auth import (
    COOKIE_NAME,
    User,
    bearer_from_request,
    build_deps,
    build_role_dep,
    cookie_kwargs,
    exchange_session_id,
    upsert_user_and_session,
)
from services import staff as staff_svc
from services import departments as dept_svc
from services.clinical_ai import (
    annotate_segments_with_callouts,
    compute_language_mix,
    extract_entities,
)
from services.patients import (
    get_or_create_patient,
    migrate_backfill,
    resolve_patient,
)
from services import aadhaar as aadhaar_mod
from services import medicines as med_repo
from services import opd as opd_svc
from services import otp as otp_svc
from services import patient_portal as portal_svc
from services import rx_ai
from services.rate_limit import LOGIN_LIMITER, SlidingWindowLimiter
from services.report_pdf import build_report_pdf
from services.rx_pdf import build_rx_pdf
from services.speaker_engine import (
    match_speaker,
    merge_windows_into_segments,
    partial_embeddings,
    update_centroid,
)
from services.transcription import transcribe_wav

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
log = logging.getLogger("cliniq")

# --- Mongo ------------------------------------------------------------------------
mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

# --- FastAPI ----------------------------------------------------------------------
app = FastAPI(title="CliniQ")
api = APIRouter(prefix="/api")

# --- Auth deps (bound to this db) -------------------------------------------------
optional_user, require_user, maybe_gate_write = build_deps(db)
require_role = build_role_dep(db, require_user)
require_admin = require_role("admin")


# --- Helpers ----------------------------------------------------------------------
def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _clean(doc: dict) -> dict:
    if doc:
        doc.pop("_id", None)
    return doc


def _default_label(index: int) -> str:
    # index is 0-based (0 → Doctor, 1 → Patient, 2+ → Speaker N)
    if index == 0:
        return "Doctor"
    if index == 1:
        return "Patient"
    return f"Speaker {index + 1}"


def patient_key(name: Optional[str]) -> Optional[str]:
    """Deterministic slug used to link a person's sessions across visits."""
    if not name:
        return None
    slug = "".join(
        ch if ch.isalnum() else "-"
        for ch in name.strip().lower()
    )
    while "--" in slug:
        slug = slug.replace("--", "-")
    return slug.strip("-") or None


# --- Models -----------------------------------------------------------------------
class SessionCreate(BaseModel):
    title: Optional[str] = None
    patient_name: Optional[str] = None
    use_saved_profiles: bool = False
    doctor_id: Optional[str] = None
    doctor_name: Optional[str] = None


class SpeakerLabelUpdate(BaseModel):
    label: str = Field(min_length=1, max_length=60)


class VoiceProfileCreate(BaseModel):
    """Save a session's speaker as a persistent, cross-session voice profile."""
    session_id: str
    speaker_id: str
    label: Optional[str] = None


class MedItem(BaseModel):
    # Core identity (from verified repo when possible)
    name: str = Field(min_length=1, max_length=120)  # brand or generic display
    generic: Optional[str] = None
    brand: Optional[str] = None
    strength: Optional[str] = None
    form: Optional[str] = None
    med_id: Optional[str] = None  # links to medicine repository if selected via typeahead

    # Prescription details (all optional so partial drafts are allowed)
    dose: Optional[str] = None
    frequency: Optional[str] = None
    duration: Optional[str] = None
    route: Optional[str] = None
    food_instruction: Optional[str] = None
    purpose: Optional[str] = None
    patient_instruction: Optional[str] = None
    precautions: Optional[str] = None
    note: Optional[str] = None

    # AI audit fields (never overwritten by doctor's edits)
    ai_suggestion: Optional[dict] = None       # snapshot of what AI proposed
    doctor_modified_fields: Optional[List[str]] = None  # which fields doctor changed


class PrescriptionUpsert(BaseModel):
    session_id: Optional[str] = None
    patient_name: Optional[str] = None
    doctor_id: Optional[str] = None
    doctor_name: Optional[str] = None
    clinic_name: Optional[str] = None
    diagnosis: Optional[str] = None
    # Allow empty during Workspace-driven draft creation; add meds in-app.
    meds: List[MedItem] = Field(default_factory=list)
    instructions: Optional[str] = None
    follow_up: Optional[str] = None


class PrescriptionPatch(BaseModel):
    patient_name: Optional[str] = None
    doctor_id: Optional[str] = None
    doctor_name: Optional[str] = None
    clinic_name: Optional[str] = None
    diagnosis: Optional[str] = None
    meds: Optional[List[MedItem]] = None
    instructions: Optional[str] = None
    follow_up: Optional[str] = None
    status: Optional[str] = None  # DRAFT | AI_SUGGESTED | DOCTOR_EDITED | CONFIRMED


# --- Atomic speaker allocation ---------------------------------------------------
async def _atomic_allocate_speaker(
    sid: str,
    embedding: np.ndarray,
    seq: int,
) -> dict:
    """Atomically allocate a new speaker id via $inc, then $push its record.

    The `$inc: speaker_counter` step is atomic and race-safe: concurrent chunk
    uploads that both need a new speaker will get distinct sequential ids.
    """
    doc = await db.sessions.find_one_and_update(
        {"id": sid},
        {"$inc": {"speaker_counter": 1}},
        return_document=ReturnDocument.AFTER,
        projection={"speaker_counter": 1, "id": 1},
    )
    if not doc:
        raise HTTPException(404, "session not found")
    idx = int(doc.get("speaker_counter") or 1)
    label = _default_label(idx - 1)
    sp = {
        "speaker_id": f"sp_{idx}",
        "label": label,
        "embedding_centroid": embedding.tolist(),
        "sample_count": 1,
        "first_seen_at": now_iso(),
    }
    event = {
        "type": "speaker_joined",
        "speaker_id": sp["speaker_id"],
        "label": label,
        "at": now_iso(),
        "seq": int(seq),
    }
    await db.sessions.update_one(
        {"id": sid},
        {"$push": {"speakers": sp, "events": event}},
    )
    return sp


async def _atomic_update_speaker_centroid(
    sid: str,
    speaker_id: str,
    new_embedding: np.ndarray,
) -> Optional[dict]:
    """Read current centroid + count, compute running average, atomically set back.

    Uses arrayFilters so we never $set the whole `speakers` array (avoiding the
    lost-update race flagged in code review).
    """
    s = await db.sessions.find_one(
        {"id": sid, "speakers.speaker_id": speaker_id},
        {"speakers": 1},
    )
    if not s:
        return None
    target = next((sp for sp in s["speakers"] if sp["speaker_id"] == speaker_id), None)
    if not target:
        return None
    new_centroid = update_centroid(
        target["embedding_centroid"],
        int(target.get("sample_count", 1)),
        new_embedding,
    )
    await db.sessions.update_one(
        {"id": sid},
        {
            "$set": {"speakers.$[sp].embedding_centroid": new_centroid},
            "$inc": {"speakers.$[sp].sample_count": 1},
        },
        array_filters=[{"sp.speaker_id": speaker_id}],
    )
    target["embedding_centroid"] = new_centroid
    target["sample_count"] = int(target.get("sample_count", 1)) + 1
    return target


def _assign_words_to_segments(
    words: List[dict],
    segments: List[dict],
) -> List[str]:
    """Return one text string per segment; each word is assigned to the segment
    whose [start,end] overlaps the word's midpoint the most.
    """
    if not segments:
        return []
    texts: List[List[str]] = [[] for _ in segments]
    if not words:
        return ["" for _ in segments]
    for w in words:
        mid = 0.5 * (float(w["start"]) + float(w["end"]))
        # find segment with max overlap
        best_i = 0
        best_overlap = -1.0
        for i, seg in enumerate(segments):
            s = max(float(seg["start"]), float(w["start"]))
            e = min(float(seg["end"]),   float(w["end"]))
            ov = max(0.0, e - s)
            if ov > best_overlap:
                best_overlap = ov
                best_i = i
        # If no overlap at all, fall back to nearest by midpoint
        if best_overlap <= 0:
            best_i = min(
                range(len(segments)),
                key=lambda i: abs(0.5 * (segments[i]["start"] + segments[i]["end"]) - mid),
            )
        texts[best_i].append((w.get("word") or "").strip())
    return [" ".join(w for w in ws if w) for ws in texts]


# --- Endpoints --------------------------------------------------------------------
@api.get("/")
async def root():
    return {"service": "cliniq", "status": "ok"}


@api.get("/health")
async def health():
    engine_ready = True
    try:
        from services.speaker_engine import _get_encoder
        _get_encoder()
    except Exception as e:
        log.warning("Engine not ready: %s", e)
        engine_ready = False
    return {"status": "ok", "engine_ready": engine_ready, "time": now_iso()}


# --- Auth (Emergent Google) --------------------------------------------------------
class AuthLoginPayload(BaseModel):
    session_id: str = Field(min_length=1)


@api.post("/auth/login")
async def auth_login(payload: AuthLoginPayload, request: Request, response: Response):
    """Exchange the one-time session_id (from URL fragment after Emergent redirect)
    for a persistent session_token + create/update user + set httpOnly cookie."""
    await LOGIN_LIMITER.enforce(request)
    prov = await exchange_session_id(payload.session_id)
    user, session_token, expires_at = await upsert_user_and_session(db, prov)
    response.set_cookie(COOKIE_NAME, session_token, **cookie_kwargs())
    return {"user": user.model_dump(), "expires_at": expires_at.isoformat()}


@api.get("/auth/me")
async def auth_me(user: Optional[User] = Depends(optional_user)):
    if not user:
        raise HTTPException(401, "not authenticated")
    return user.model_dump()


@api.post("/auth/logout")
async def auth_logout(request: Request, response: Response):
    token = request.cookies.get(COOKIE_NAME) or bearer_from_request(request)
    if token:
        await db.user_sessions.delete_one({"session_token": token})
    response.delete_cookie(COOKIE_NAME, path="/", samesite="none", secure=True)
    return {"ok": True}


@api.post("/sessions")
async def create_session(
    payload: SessionCreate,
    x_doctor_id: Optional[str] = Header(default=None),
    x_doctor_name: Optional[str] = Header(default=None),
    user: Optional[User] = Depends(maybe_gate_write),
):
    sid = str(uuid.uuid4())
    speakers: List[dict] = []
    events: List[dict] = []
    speaker_counter = 0
    # Auth wins over header wins over body.
    doctor_id = (user.user_id if user else None) or x_doctor_id or payload.doctor_id
    doctor_name = (user.name if user else None) or x_doctor_name or payload.doctor_name

    # Upsert the patient into the first-class `patients` collection so future
    # sessions link to a stable patient_id (not just the free-text slug).
    patient_doc = await get_or_create_patient(db, name=payload.patient_name, doctor_id=doctor_id)
    p_id = patient_doc["id"] if patient_doc else None
    p_key = patient_doc["key"] if patient_doc else patient_key(payload.patient_name)
    # Opt-in: seed with the saved cross-session voice profiles so this session
    # can re-identify the doctor / regulars from prior visits.
    if payload.use_saved_profiles:
        q = {"doctor_id": doctor_id} if doctor_id else {}
        cur = db.voice_profiles.find(q, {"_id": 0}).sort("last_used_at", -1)
        profiles = await cur.to_list(50)
        for p in profiles:
            speaker_counter += 1
            sp = {
                "speaker_id": f"sp_{speaker_counter}",
                "label": p.get("label") or _default_label(speaker_counter - 1),
                "embedding_centroid": p["embedding_centroid"],
                "sample_count": int(p.get("sample_count", 1)),
                "first_seen_at": now_iso(),
                "profile_id": p["id"],  # link back to persistent profile
            }
            speakers.append(sp)
            events.append({
                "type": "profile_loaded",
                "speaker_id": sp["speaker_id"],
                "label": sp["label"],
                "profile_id": p["id"],
                "at": now_iso(),
                "seq": 0,
            })
    doc = {
        "id": sid,
        "title": payload.title or "Consultation",
        "patient_name": payload.patient_name,
        "patient_key": p_key,
        "patient_id": p_id,
        "status": "active",
        "created_at": now_iso(),
        "ended_at": None,
        "speakers": speakers,
        "speaker_counter": speaker_counter,
        "events": events,
        "use_saved_profiles": payload.use_saved_profiles,
        "doctor_id": doctor_id,
        "doctor_name": doctor_name,
    }
    await db.sessions.insert_one(doc)
    return _clean(doc)


@api.get("/sessions")
async def list_sessions(x_doctor_id: Optional[str] = Header(default=None)):
    q: dict = {}
    if x_doctor_id:
        q["doctor_id"] = x_doctor_id
    cur = db.sessions.find(q, {"_id": 0}).sort("created_at", -1)
    items = await cur.to_list(200)
    for s in items:
        cnt = await db.transcripts.count_documents({"session_id": s["id"]})
        s["segment_count"] = cnt
    return items


@api.get("/sessions/{sid}")
async def get_session(sid: str):
    s = await db.sessions.find_one({"id": sid}, {"_id": 0})
    if not s:
        raise HTTPException(404, "session not found")
    cur = db.transcripts.find({"session_id": sid}, {"_id": 0}).sort([("seq", 1), ("sub_seq", 1)])
    segments = await cur.to_list(5000)
    s["segments"] = segments
    return s


@api.post("/sessions/{sid}/end")
async def end_session(sid: str):
    s = await db.sessions.find_one({"id": sid})
    if not s:
        raise HTTPException(404, "session not found")
    await db.sessions.update_one(
        {"id": sid},
        {"$set": {"status": "ended", "ended_at": now_iso()}},
    )
    return {"status": "ended"}


@api.patch("/sessions/{sid}/speakers/{speaker_id}")
async def rename_speaker(sid: str, speaker_id: str, payload: SpeakerLabelUpdate):
    s = await db.sessions.find_one({"id": sid})
    if not s:
        raise HTTPException(404, "session not found")
    res = await db.sessions.update_one(
        {"id": sid, "speakers.speaker_id": speaker_id},
        {"$set": {"speakers.$.label": payload.label}},
    )
    if res.matched_count == 0:
        raise HTTPException(404, "speaker not found")
    return {"speaker_id": speaker_id, "label": payload.label}


@api.post("/sessions/{sid}/chunk")
async def upload_chunk(
    sid: str,
    audio: UploadFile = File(...),
    seq: int = Form(0),
    hint_language: Optional[str] = Form(None),
):
    """Sub-window diarization + word-level Whisper alignment.

    Steps:
      1. Decode audio → 16kHz mono float32 + wav bytes
      2. Compute per-sub-window embeddings (1.6s window, ~1.6/s rate)
      3. For each window: match to session speakers or allocate a new one
         (atomic via $inc counter — race-safe)
      4. Merge consecutive same-speaker windows into contiguous segments
      5. Transcribe once with Whisper (word timestamps)
      6. Assign words to segments by timestamp overlap
      7. Persist one transcript doc per segment; return them all.
    """
    session = await db.sessions.find_one({"id": sid})
    if not session:
        raise HTTPException(404, "session not found")
    if session.get("status") != "active":
        raise HTTPException(400, "session is not active")

    raw = await audio.read()
    if not raw:
        raise HTTPException(400, "empty audio")

    ct = (audio.content_type or "").lower()
    in_ext = "webm"
    if "ogg" in ct: in_ext = "ogg"
    elif "wav" in ct or "wave" in ct: in_ext = "wav"
    elif "mp4" in ct or "m4a" in ct: in_ext = "m4a"

    try:
        audio_np, sr, wav_bytes = await decode_audio_chunk(raw, in_ext=in_ext)
    except Exception as e:
        log.exception("audio decode failed")
        # sanitized error — no internal paths
        raise HTTPException(400, "audio decode failed")

    duration = len(audio_np) / float(sr)
    if duration < 0.4:
        return {"skipped": "too_short", "duration": duration, "segments": []}

    # 1) Sub-window embeddings (aligned to input timeline, no silence trim)
    windows = partial_embeddings(audio_np, rate=1.6)
    if not windows:
        return {"skipped": "no_speech", "duration": duration, "segments": []}

    # 2) Speaker assignment per window
    #    Refresh known speakers between allocations so newly-created speakers
    #    within the same chunk can be matched by later windows.
    session = await db.sessions.find_one({"id": sid})
    known: List[dict] = list(session.get("speakers", []))
    new_speakers_created: List[dict] = []
    assigned_windows: List[dict] = []
    for w in windows:
        emb = w["embedding"]
        matched_id, sim, overlap, _ = match_speaker(emb, known)
        if matched_id is None:
            # No match → allocate new speaker atomically
            new_sp = await _atomic_allocate_speaker(sid, emb, seq)
            known.append(new_sp)
            new_speakers_created.append(new_sp)
            assigned_windows.append({
                "start": w["start"], "end": w["end"],
                "speaker_id": new_sp["speaker_id"],
                "similarity": float(sim),
                "overlap": bool(overlap),
                "_new": True,
                "_emb": emb,
            })
        else:
            assigned_windows.append({
                "start": w["start"], "end": w["end"],
                "speaker_id": matched_id,
                "similarity": float(sim),
                "overlap": bool(overlap),
                "_new": False,
                "_emb": emb,
            })

    # 3) Update centroids atomically for matched speakers (average embedding
    #    of all matched windows per speaker for one call each)
    by_sp: dict = {}
    for aw in assigned_windows:
        if aw["_new"]:
            continue
        by_sp.setdefault(aw["speaker_id"], []).append(aw["_emb"])
    for sp_id, embs in by_sp.items():
        mean_emb = np.mean(np.stack(embs, axis=0), axis=0)
        n = float(np.linalg.norm(mean_emb))
        if n > 0:
            mean_emb = mean_emb / n
        await _atomic_update_speaker_centroid(sid, sp_id, mean_emb.astype(np.float32))

    # 4) Merge consecutive same-speaker windows → segments
    merged = merge_windows_into_segments([
        {k: v for k, v in aw.items() if not k.startswith("_")}
        for aw in assigned_windows
    ])

    # 5) Whisper transcription with word timestamps
    stt = await transcribe_wav(wav_bytes, hint_language=hint_language, with_word_timestamps=True)
    language = stt.get("language")
    words = stt.get("words") or []

    # 6) Assign words to segments
    texts = _assign_words_to_segments(words, merged)
    if not texts and stt.get("text"):
        # No word timestamps came back — fall back to placing whole text in the
        # longest segment.
        texts = ["" for _ in merged]
        if merged:
            longest = max(range(len(merged)), key=lambda i: merged[i]["end"] - merged[i]["start"])
            texts[longest] = stt["text"]

    # 7) Refresh speaker labels & persist
    session_after = await db.sessions.find_one({"id": sid}, {"speakers": 1})
    label_by = {sp["speaker_id"]: sp["label"] for sp in (session_after or {}).get("speakers", [])}

    segments_out: List[dict] = []
    for i, seg in enumerate(merged):
        text = texts[i] if i < len(texts) else ""
        if not text.strip():
            continue
        doc = {
            "id": str(uuid.uuid4()),
            "session_id": sid,
            "seq": int(seq),
            "sub_seq": i,
            "speaker_id": seg["speaker_id"],
            "speaker_label": label_by.get(seg["speaker_id"], ""),
            "text": text.strip(),
            "language": language,
            "start": float(seg["start"]),
            "end": float(seg["end"]),
            "duration": float(seg["end"] - seg["start"]),
            "similarity": float(seg.get("similarity", 0.0)),
            "overlap": bool(seg.get("overlap", False)),
            "created_at": now_iso(),
        }
        await db.transcripts.insert_one(dict(doc))
        doc.pop("_id", None)
        segments_out.append(doc)

    # Refresh full speaker list to return
    session_final = await db.sessions.find_one({"id": sid}, {"_id": 0, "speakers": 1})
    return {
        "segments": segments_out,
        "new_speakers": [sp["speaker_id"] for sp in new_speakers_created],
        "speakers": (session_final or {}).get("speakers", []),
        "duration": duration,
    }


@api.post("/sessions/{sid}/report")
async def generate_report(sid: str):
    s = await db.sessions.find_one({"id": sid}, {"_id": 0})
    if not s:
        raise HTTPException(404, "session not found")
    segs = await db.transcripts.find({"session_id": sid}, {"_id": 0}).sort(
        [("seq", 1), ("sub_seq", 1)]
    ).to_list(10000)

    by_speaker: dict = {}
    lang_counts: dict = {}
    for seg in segs:
        sid_key = seg["speaker_id"]
        by_speaker.setdefault(sid_key, {
            "speaker_id": sid_key,
            "label": seg.get("speaker_label"),
            "utterances": [],
        })
        by_speaker[sid_key]["utterances"].append({
            "seq": seg["seq"],
            "sub_seq": seg.get("sub_seq", 0),
            "text": seg["text"],
            "language": seg.get("language"),
            "overlap": seg.get("overlap", False),
        })
        lg = seg.get("language")
        if lg:
            lang_counts[lg] = lang_counts.get(lg, 0) + 1

    labels = {sp["speaker_id"]: sp["label"] for sp in s.get("speakers", [])}
    for k, v in by_speaker.items():
        v["label"] = labels.get(k, v["label"])

    report = {
        "session_id": sid,
        "title": s.get("title"),
        "patient_name": s.get("patient_name"),
        "created_at": s.get("created_at"),
        "ended_at": s.get("ended_at"),
        "speakers": s.get("speakers", []),
        "timeline": s.get("events", []),
        "grouped_transcript": list(by_speaker.values()),
        "languages_detected": lang_counts,
        "segment_count": len(segs),
        "generated_at": now_iso(),
    }
    await db.reports.update_one(
        {"session_id": sid},
        {"$set": report},
        upsert=True,
    )
    return report


@api.get("/sessions/{sid}/report.pdf")
async def download_report_pdf(sid: str):
    """Generate (if needed) + return the visit report as a PDF."""
    s = await db.sessions.find_one({"id": sid}, {"_id": 0})
    if not s:
        raise HTTPException(404, "session not found")
    # Always rebuild the report to reflect latest labels
    report = await generate_report(sid)
    pdf_bytes = build_report_pdf(report)
    safe_title = (report.get("title") or "consultation").replace("/", "-")[:60]
    filename = f"cliniq-{safe_title}-{sid[:8]}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# --- Voice Profiles (cross-session, opt-in) ---------------------------------------
@api.post("/sessions/{sid}/extract-entities")
async def extract_clinical_entities(sid: str):
    """Run LLM extraction over the current transcript and persist on the session."""
    s = await db.sessions.find_one({"id": sid}, {"_id": 0})
    if not s:
        raise HTTPException(404, "session not found")
    segs = await db.transcripts.find({"session_id": sid}, {"_id": 0}).sort(
        [("seq", 1), ("sub_seq", 1)]
    ).to_list(10000)
    try:
        entities = await extract_entities(s, segs)
    except Exception:
        log.exception("clinical extraction failed for %s", sid)
        raise HTTPException(502, "extraction failed")
    entities["extracted_at"] = now_iso()
    await db.sessions.update_one(
        {"id": sid},
        {"$set": {"clinical": entities}},
    )
    return entities


@api.get("/sessions/{sid}/summary")
async def session_summary(sid: str):
    """One-shot payload for the Medical Summary view: session + segments (with
    AI callouts annotated) + language mix + latest clinical extraction (if any).
    """
    s = await db.sessions.find_one({"id": sid}, {"_id": 0})
    if not s:
        raise HTTPException(404, "session not found")
    segs = await db.transcripts.find({"session_id": sid}, {"_id": 0}).sort(
        [("seq", 1), ("sub_seq", 1)]
    ).to_list(10000)
    clinical = s.get("clinical") or {}
    annotated = annotate_segments_with_callouts(segs, clinical.get("symptoms") or [])
    lang_mix = compute_language_mix(segs)
    return {
        "session": s,
        "segments": annotated,
        "language_mix": lang_mix,
        "clinical": clinical,
    }


# --- Voice Profiles (cross-session, opt-in) ---------------------------------------
@api.get("/voice-profiles")
async def list_voice_profiles():
    cur = db.voice_profiles.find({}, {"_id": 0, "embedding_centroid": 0}).sort("last_used_at", -1)
    return await cur.to_list(200)


@api.post("/voice-profiles")
async def save_voice_profile(payload: VoiceProfileCreate):
    """Copy a session speaker's centroid into the persistent voice_profiles collection."""
    s = await db.sessions.find_one({"id": payload.session_id}, {"speakers": 1})
    if not s:
        raise HTTPException(404, "session not found")
    sp = next((x for x in s.get("speakers", []) if x["speaker_id"] == payload.speaker_id), None)
    if not sp:
        raise HTTPException(404, "speaker not found in session")
    label = (payload.label or sp.get("label") or "Voice").strip()
    if not label:
        raise HTTPException(400, "label required")
    pid = f"vp_{uuid.uuid4().hex[:12]}"
    doc = {
        "id": pid,
        "label": label,
        "embedding_centroid": sp["embedding_centroid"],
        "sample_count": int(sp.get("sample_count", 1)),
        "created_at": now_iso(),
        "last_used_at": now_iso(),
        "usage_count": 1,
        "source_session_id": payload.session_id,
        "source_speaker_id": payload.speaker_id,
    }
    await db.voice_profiles.insert_one(doc)
    doc.pop("_id", None)
    # Don't ship the centroid array back
    doc.pop("embedding_centroid", None)
    return doc


@api.delete("/voice-profiles/{pid}")
async def delete_voice_profile(pid: str):
    res = await db.voice_profiles.delete_one({"id": pid})
    if res.deleted_count == 0:
        raise HTTPException(404, "profile not found")
    return {"deleted": pid}


# --- Patient Timelines (cross-session, keyed by slug of patient_name) -------------
def _empty_agg():
    return {
        "symptoms": {},         # name -> count
        "meds": {},             # name -> count
        "diagnoses": [],        # list of {diagnosis, at}
        "allergies": set(),
        "concerns": [],         # list of {title, detail, at}
    }


async def _aggregate_patient(pk: str, sessions: List[dict]) -> dict:
    agg = _empty_agg()
    for s in sessions:
        clinical = s.get("clinical") or {}
        for sym in clinical.get("symptoms") or []:
            name = (sym.get("name") or "").strip()
            if name:
                agg["symptoms"][name] = agg["symptoms"].get(name, 0) + 1
        for m in clinical.get("prescribed_meds") or []:
            name = (m.get("name") or "").strip()
            if name:
                agg["meds"][name] = agg["meds"].get(name, 0) + 1
        d = (clinical.get("diagnosis") or "").strip()
        if d:
            agg["diagnoses"].append({"diagnosis": d, "at": s.get("created_at"), "session_id": s["id"]})
        for a in clinical.get("allergies") or []:
            if isinstance(a, str) and a.strip():
                agg["allergies"].add(a.strip())
        for c in clinical.get("potential_concerns") or []:
            if isinstance(c, dict):
                agg["concerns"].append({
                    "title": c.get("title"),
                    "detail": c.get("detail"),
                    "at": s.get("created_at"),
                    "session_id": s["id"],
                })
    return {
        "symptoms":   [{"name": k, "count": v} for k, v in sorted(agg["symptoms"].items(), key=lambda x: -x[1])],
        "meds":       [{"name": k, "count": v} for k, v in sorted(agg["meds"].items(), key=lambda x: -x[1])],
        "diagnoses":  agg["diagnoses"],
        "allergies":  sorted(agg["allergies"]),
        "concerns":   agg["concerns"],
    }


@api.get("/patients")
async def list_patients(x_doctor_id: Optional[str] = Header(default=None)):
    """Group sessions by patient_key. Ignores sessions with no patient_name.
    Filters by X-Doctor-Id header when present."""
    q: dict = {"patient_key": {"$ne": None}}
    if x_doctor_id:
        q["doctor_id"] = x_doctor_id
    cur = db.sessions.find(q, {"_id": 0})
    all_sessions = await cur.to_list(2000)
    by_key: dict = {}
    for s in all_sessions:
        pk = s.get("patient_key")
        if not pk:
            continue
        by_key.setdefault(pk, {
            "patient_key": pk,
            "patient_name": s.get("patient_name"),
            "visit_count": 0,
            "last_visit_at": None,
            "first_visit_at": None,
            "latest_diagnosis": None,
        })
        b = by_key[pk]
        b["visit_count"] += 1
        ts = s.get("created_at") or ""
        if not b["first_visit_at"] or ts < b["first_visit_at"]:
            b["first_visit_at"] = ts
        if not b["last_visit_at"] or ts > b["last_visit_at"]:
            b["last_visit_at"] = ts
            cd = (s.get("clinical") or {}).get("diagnosis")
            if cd:
                b["latest_diagnosis"] = cd
    items = list(by_key.values())
    items.sort(key=lambda x: x["last_visit_at"] or "", reverse=True)
    return items


@api.get("/patients/{pk}")
async def get_patient_timeline(pk: str, x_doctor_id: Optional[str] = Header(default=None)):
    """Accepts either the patient_id (`pt_...`) or the slug (patient_key)."""
    if pk.startswith("pt_"):
        sessions_q = {"patient_id": pk}
    else:
        sessions_q = {"patient_key": pk}
    if x_doctor_id:
        sessions_q["doctor_id"] = x_doctor_id
    cur = db.sessions.find(sessions_q, {"_id": 0}).sort("created_at", -1)
    sessions = await cur.to_list(500)
    if not sessions:
        raise HTTPException(404, "patient not found")
    for s in sessions:
        s["segment_count"] = await db.transcripts.count_documents({"session_id": s["id"]})
    aggregate = await _aggregate_patient(pk, sessions)
    return {
        "patient_id": sessions[0].get("patient_id"),
        "patient_key": sessions[0].get("patient_key"),
        "patient_name": sessions[0].get("patient_name"),
        "visit_count": len(sessions),
        "first_visit_at": sessions[-1].get("created_at"),
        "last_visit_at": sessions[0].get("created_at"),
        "sessions": sessions,
        "aggregate": aggregate,
    }


@api.post("/admin/migrate-patients")
async def admin_migrate_patients(_: User = Depends(require_user)):
    """One-shot: backfill `patient_id` on sessions/prescriptions/voice_profiles.
    Requires an authenticated user (any user — it's idempotent + safe)."""
    return await migrate_backfill(db)


# --- Prescriptions (first-class) --------------------------------------------------
def _mk_rx_doc(base: dict) -> dict:
    """Ensure fields + generate id."""
    now = now_iso()
    return {
        "id": base.get("id") or f"rx_{uuid.uuid4().hex[:12]}",
        "session_id": base.get("session_id"),
        "patient_name": base.get("patient_name"),
        "patient_key": patient_key(base.get("patient_name")),
        "patient_id": base.get("patient_id"),
        "doctor_id": base.get("doctor_id"),
        "doctor_name": base.get("doctor_name") or "Attending Physician",
        "clinic_name": base.get("clinic_name") or "CliniQ Clinic",
        "diagnosis": base.get("diagnosis") or "",
        "meds": base.get("meds") or [],
        "instructions": base.get("instructions") or "",
        "follow_up": base.get("follow_up") or "",
        # Status machine per product brief (Section 18)
        "status": base.get("status") or "DRAFT",
        "confirmed_at": base.get("confirmed_at"),
        "confirmed_by": base.get("confirmed_by"),
        "created_at": base.get("created_at") or now,
        "updated_at": now,
    }


VALID_RX_STATUS = {"DRAFT", "AI_SUGGESTED", "DOCTOR_REVIEW", "DOCTOR_EDITED", "CONFIRMED", "CANCELLED"}


@api.get("/prescriptions")
async def list_prescriptions(
    patient_key: Optional[str] = None,
    session_id: Optional[str] = None,
    x_doctor_id: Optional[str] = Header(default=None),
):
    q: dict = {}
    if patient_key:
        q["patient_key"] = patient_key
    if session_id:
        q["session_id"] = session_id
    if x_doctor_id:
        q["doctor_id"] = x_doctor_id
    cur = db.prescriptions.find(q, {"_id": 0}).sort("created_at", -1)
    return await cur.to_list(500)


@api.get("/prescriptions/{rid}")
async def get_prescription(rid: str):
    r = await db.prescriptions.find_one({"id": rid}, {"_id": 0})
    if not r:
        raise HTTPException(404, "prescription not found")
    return r


@api.post("/prescriptions")
async def create_prescription(
    payload: PrescriptionUpsert,
    x_doctor_id: Optional[str] = Header(default=None),
    x_doctor_name: Optional[str] = Header(default=None),
    user: Optional[User] = Depends(maybe_gate_write),
):
    data = payload.model_dump()
    # Auth wins over header wins over body for doctor identity.
    if user:
        data["doctor_id"] = user.user_id
        if not data.get("doctor_name"):
            data["doctor_name"] = user.name
    elif x_doctor_id:
        data["doctor_id"] = x_doctor_id
    if x_doctor_name and not data.get("doctor_name"):
        data["doctor_name"] = x_doctor_name
    # normalize meds objects
    data["meds"] = [MedItem(**m).model_dump() if not isinstance(m, MedItem) else m.model_dump()
                    for m in (data.get("meds") or [])]
    # Auto-link to patients collection
    patient_doc = await get_or_create_patient(db, name=data.get("patient_name"), doctor_id=data.get("doctor_id"))
    if patient_doc:
        data["patient_id"] = patient_doc["id"]
    doc = _mk_rx_doc(data)
    await db.prescriptions.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@api.post("/sessions/{sid}/prescription")
async def draft_prescription_from_session(
    sid: str,
    x_doctor_id: Optional[str] = Header(default=None),
    x_doctor_name: Optional[str] = Header(default=None),
    user: Optional[User] = Depends(maybe_gate_write),
):
    """Auto-draft a prescription from the session's clinical.prescribed_meds.
    (Allows empty meds — the draft is meant to be edited before printing.)"""
    s = await db.sessions.find_one({"id": sid}, {"_id": 0})
    if not s:
        raise HTTPException(404, "session not found")
    clinical = s.get("clinical") or {}
    meds_src = clinical.get("prescribed_meds") or []
    meds = []
    for m in meds_src:
        try:
            meds.append(MedItem(
                name=(m.get("name") or "").strip() or "Medication",
                dose=m.get("dose"),
                note=m.get("note"),
            ).model_dump())
        except Exception:
            log.debug("skipping malformed med item: %r", m)
            continue
    doc = _mk_rx_doc({
        "session_id": sid,
        "patient_name": s.get("patient_name"),
        "patient_id": s.get("patient_id"),
        "diagnosis": clinical.get("diagnosis"),
        "meds": meds,
        "doctor_id": (user.user_id if user else None) or x_doctor_id or s.get("doctor_id"),
        "doctor_name": (user.name if user else None) or x_doctor_name or s.get("doctor_name") or "Attending Physician",
    })
    await db.prescriptions.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@api.patch("/prescriptions/{rid}")
async def update_prescription(
    rid: str,
    payload: PrescriptionPatch,
    x_doctor_id: Optional[str] = Header(default=None),
    x_doctor_name: Optional[str] = Header(default=None),
):
    r = await db.prescriptions.find_one({"id": rid})
    if not r:
        raise HTTPException(404, "prescription not found")
    updates = {k: v for k, v in payload.model_dump(exclude_unset=True).items() if v is not None}
    # Header overrides body for doctor identity (consistent with create endpoints)
    if x_doctor_id:
        updates["doctor_id"] = x_doctor_id
    if x_doctor_name and "doctor_name" not in updates:
        updates["doctor_name"] = x_doctor_name
    if "patient_name" in updates:
        updates["patient_key"] = patient_key(updates["patient_name"])
    if "meds" in updates:
        updates["meds"] = [MedItem(**m).model_dump() if not isinstance(m, MedItem) else m.model_dump()
                          for m in (updates["meds"] or [])]
    updates["updated_at"] = now_iso()
    await db.prescriptions.update_one({"id": rid}, {"$set": updates})
    r2 = await db.prescriptions.find_one({"id": rid}, {"_id": 0})
    return r2


@api.delete("/prescriptions/{rid}")
async def delete_prescription(rid: str):
    res = await db.prescriptions.delete_one({"id": rid})
    if res.deleted_count == 0:
        raise HTTPException(404, "prescription not found")
    return {"deleted": rid}


@api.get("/prescriptions/{rid}/pdf")
async def prescription_pdf(rid: str):
    r = await db.prescriptions.find_one({"id": rid}, {"_id": 0})
    if not r:
        raise HTTPException(404, "prescription not found")
    pdf_bytes = build_rx_pdf(r)
    safe = (r.get("patient_name") or "patient").replace("/", "-")[:40]
    filename = f"cliniq-rx-{safe}-{rid}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# --- Context-Aware Prescription Intelligence ------------------------------------
@api.get("/medicines/search")
async def medicines_search(
    q: str,
    limit: int = 12,
    session_id: Optional[str] = None,
):
    """Fast medicine typeahead. Optional session_id boosts ranking by
    consultation symptoms/diagnosis (verified DB — no LLM invention)."""
    context_tokens: List[str] = []
    if session_id:
        s = await db.sessions.find_one({"id": session_id}, {"clinical": 1})
        if s:
            clinical = s.get("clinical") or {}
            for sym in clinical.get("symptoms") or []:
                nm = (sym.get("name") or "").lower().strip()
                if nm:
                    context_tokens.append(nm)
            d = (clinical.get("diagnosis") or "").lower().strip()
            if d:
                context_tokens.append(d)
    return {"items": med_repo.search(q, limit=limit, context_tokens=context_tokens)}


class RxContextResponse(BaseModel):
    patient: dict
    consultation: dict
    relevant_history: dict


@api.get("/prescriptions/{rid}/workspace-context")
async def rx_workspace_context(rid: str):
    """Structured context for the Rx workspace UI: patient basics,
    consultation summary, relevant history (previous meds, allergies)."""
    r = await db.prescriptions.find_one({"id": rid}, {"_id": 0})
    if not r:
        raise HTTPException(404, "prescription not found")

    # Patient
    patient = {}
    if r.get("patient_id"):
        p = await db.patients.find_one({"id": r["patient_id"]}, {"_id": 0}) or {}
        patient = {
            "id": p.get("id"),
            "name": p.get("name") or r.get("patient_name"),
            "age": p.get("age"),
            "gender": p.get("gender"),
            "phone": p.get("phone"),
        }
    else:
        patient = {"name": r.get("patient_name")}

    # Consultation
    consultation: dict = {"session_id": r.get("session_id")}
    if r.get("session_id"):
        s = await db.sessions.find_one(
            {"id": r["session_id"]}, {"_id": 0, "clinical": 1, "created_at": 1, "title": 1}
        ) or {}
        clinical = s.get("clinical") or {}
        consultation.update({
            "title": s.get("title"),
            "date": s.get("created_at"),
            "symptoms": [sy.get("name") for sy in (clinical.get("symptoms") or []) if sy.get("name")],
            "diagnosis": clinical.get("diagnosis"),
            "allergies": [a.get("name") if isinstance(a, dict) else a
                          for a in (clinical.get("allergies") or [])],
            "prescribed_meds_from_transcript": [
                {"name": m.get("name"), "dose": m.get("dose"), "note": m.get("note")}
                for m in (clinical.get("prescribed_meds") or [])
            ],
        })

    # Relevant history — previous Rx for this patient
    relevant_history: dict = {"previous_medications": [], "previous_allergies": []}
    if r.get("patient_id"):
        # Previous prescriptions (last 5, excluding current)
        prev_cur = db.prescriptions.find(
            {"patient_id": r["patient_id"], "id": {"$ne": rid}},
            {"_id": 0, "id": 1, "meds": 1, "diagnosis": 1, "created_at": 1, "status": 1},
        ).sort("created_at", -1).limit(5)
        prev = await prev_cur.to_list(5)
        # Extract unique previous meds
        seen_meds = set()
        prev_meds = []
        for p in prev:
            for m in p.get("meds") or []:
                nm = (m.get("brand") or m.get("name") or "").strip()
                if nm and nm.lower() not in seen_meds:
                    seen_meds.add(nm.lower())
                    prev_meds.append({
                        "name": nm,
                        "strength": m.get("strength"),
                        "at": p.get("created_at"),
                        "rx_id": p.get("id"),
                    })
        relevant_history["previous_medications"] = prev_meds[:10]

        # Allergies from any past session
        allergy_agg = set()
        prev_sessions = await db.sessions.find(
            {"patient_id": r["patient_id"]}, {"clinical": 1}
        ).to_list(50)
        for ps in prev_sessions:
            for a in (ps.get("clinical") or {}).get("allergies") or []:
                nm = a.get("name") if isinstance(a, dict) else a
                if nm:
                    allergy_agg.add(nm.strip())
        relevant_history["previous_allergies"] = sorted(allergy_agg)

    return {"patient": patient, "consultation": consultation, "relevant_history": relevant_history}


class RxAiSuggestRequest(BaseModel):
    med_id: Optional[str] = None
    brand: Optional[str] = None
    generic: Optional[str] = None
    strength: Optional[str] = None
    form: Optional[str] = None


@api.post("/prescriptions/{rid}/ai-suggest-med")
async def rx_ai_suggest_med(rid: str, payload: RxAiSuggestRequest):
    """Given a doctor-selected medicine (verified id or free-text), generate
    AI-suggested dose/frequency/duration/instructions using consultation context.
    Doctor's audit trail is preserved — this endpoint returns the suggestion
    but does NOT persist it; the doctor's PATCH does."""
    if not payload.med_id and not payload.brand and not payload.generic:
        raise HTTPException(400, "med_id or brand/generic required")

    # Load medicine identity from verified repo when available
    med = None
    if payload.med_id:
        med = med_repo.get_by_id(payload.med_id)
    if not med:
        med = {
            "id": payload.med_id or "custom",
            "brand": payload.brand,
            "generic": payload.generic,
            "strength": payload.strength,
            "form": payload.form,
            "route": "Oral",
            "common_adult_dose": None,
            "common_frequency": None,
            "common_duration": None,
            "food_instruction": None,
            "common_indications": [],
        }
    # Load context from prescription's session
    ctx = await rx_workspace_context(rid)
    consultation = ctx.get("consultation") or {}

    suggestion = await rx_ai.suggest_medication_details(
        medicine=med,
        consultation_context=consultation,
        session_id=f"rx-sug-{rid}",
    )
    return {"medicine": med, "suggestion": suggestion}


@api.post("/prescriptions/{rid}/ai-rank")
async def rx_ai_rank(rid: str, payload: dict):
    """Re-rank a caller-supplied candidate list by clinical relevance to the
    current consultation. Payload: {candidates: [{id,brand,generic,strength,form,common_indications}]}"""
    candidates = payload.get("candidates") or []
    if not candidates:
        return {"ranking": []}
    ctx = await rx_workspace_context(rid)
    consultation = ctx.get("consultation") or {}
    ranked = await rx_ai.rank_medicines(
        candidates=candidates,
        consultation_context=consultation,
        session_id=f"rx-rank-{rid}",
    )
    return {"ranking": ranked}


class RxConfirmPayload(BaseModel):
    meds: Optional[List[MedItem]] = None
    diagnosis: Optional[str] = None
    instructions: Optional[str] = None
    follow_up: Optional[str] = None


@api.post("/prescriptions/{rid}/confirm")
async def confirm_prescription(
    rid: str,
    payload: RxConfirmPayload,
    x_doctor_id: Optional[str] = Header(default=None),
    x_doctor_name: Optional[str] = Header(default=None),
    user: Optional[User] = Depends(maybe_gate_write),
):
    """Explicit doctor confirmation — transitions status to CONFIRMED.
    Stores confirmed_at + confirmed_by. Any final edits in payload are saved
    atomically with the status transition."""
    r = await db.prescriptions.find_one({"id": rid})
    if not r:
        raise HTTPException(404, "prescription not found")

    updates: dict = {}
    if payload.meds is not None:
        updates["meds"] = [
            MedItem(**m).model_dump() if not isinstance(m, MedItem) else m.model_dump()
            for m in payload.meds
        ]
        if not updates["meds"]:
            raise HTTPException(400, "cannot confirm empty prescription")
    if payload.diagnosis is not None:
        updates["diagnosis"] = payload.diagnosis
    if payload.instructions is not None:
        updates["instructions"] = payload.instructions
    if payload.follow_up is not None:
        updates["follow_up"] = payload.follow_up

    confirmed_by = (user.user_id if user else None) or x_doctor_id or r.get("doctor_id")
    confirmed_by_name = (user.name if user else None) or x_doctor_name or r.get("doctor_name")

    updates.update({
        "status": "CONFIRMED",
        "confirmed_at": now_iso(),
        "confirmed_by": confirmed_by,
        "confirmed_by_name": confirmed_by_name,
        "updated_at": now_iso(),
    })
    # Guard: must have at least one med
    final_meds = updates.get("meds") if "meds" in updates else r.get("meds") or []
    if not final_meds:
        raise HTTPException(400, "cannot confirm empty prescription")

    await db.prescriptions.update_one({"id": rid}, {"$set": updates})
    r2 = await db.prescriptions.find_one({"id": rid}, {"_id": 0})
    return r2


@api.get("/prescriptions/{rid}/patient-plan")
async def prescription_patient_plan(rid: str, lang: str = "en"):
    """Patient-friendly medication plan in target language (en|hi).
    Only available for CONFIRMED prescriptions."""
    r = await db.prescriptions.find_one({"id": rid}, {"_id": 0})
    if not r:
        raise HTTPException(404, "prescription not found")
    if r.get("status") != "CONFIRMED":
        raise HTTPException(400, "patient plan available only after confirmation")
    plan = await rx_ai.generate_patient_plan(
        prescription=r,
        target_language=lang,
        session_id=f"rx-plan-{rid}-{lang}",
    )
    return {"prescription_id": rid, "plan": plan}


@api.get("/prescriptions/{rid}/completeness")
async def prescription_completeness(rid: str):
    """Non-blocking review: checks each med for missing fields."""
    r = await db.prescriptions.find_one({"id": rid}, {"_id": 0})
    if not r:
        raise HTTPException(404, "prescription not found")
    warnings = []
    for i, m in enumerate(r.get("meds") or []):
        med_name = m.get("brand") or m.get("name") or f"Medicine #{i+1}"
        for field, label in [
            ("dose", "dose"), ("frequency", "frequency"), ("duration", "duration"),
        ]:
            if not (m.get(field) or "").strip():
                warnings.append({"med_index": i, "med": med_name,
                                 "field": field, "message": f"{label} not specified"})
    if not (r.get("follow_up") or "").strip():
        warnings.append({"scope": "prescription", "field": "follow_up",
                         "message": "Follow-up interval has not been specified."})
    return {"prescription_id": rid, "warnings": warnings, "complete": len(warnings) == 0}


# --- Patient Portal (magic-link) --------------------------------------------------
PORTAL_INVITE_LIMITER = SlidingWindowLimiter(max_hits=30, window_sec=300.0)  # per IP
PORTAL_VIEW_LIMITER   = SlidingWindowLimiter(max_hits=120, window_sec=60.0)  # per IP


class PortalInvitePayload(BaseModel):
    patient_id: Optional[str] = None
    session_id: Optional[str] = None
    prescription_id: Optional[str] = None
    phone: Optional[str] = Field(default=None, max_length=20)
    ttl_hours: int = Field(default=72, ge=1, le=720)  # 30-day max
    scopes: Optional[list[str]] = None


def _portal_base_url(request: Request) -> str:
    """Build the origin the SMS link should point to. Prefer PORTAL_PUBLIC_URL
    env if set (production), else use the incoming request's own origin."""
    override = os.environ.get("PORTAL_PUBLIC_URL")
    if override:
        return override.rstrip("/")
    origin = request.headers.get("origin") or request.headers.get("referer") or ""
    if origin:
        # Extract scheme+host+port
        from urllib.parse import urlsplit
        p = urlsplit(origin)
        if p.scheme and p.netloc:
            return f"{p.scheme}://{p.netloc}"
    # Fallback: rebuild from request
    return f"{request.url.scheme}://{request.url.netloc}"


async def _resolve_patient_for_invite(payload: PortalInvitePayload) -> tuple[str, Optional[str], Optional[str]]:
    """Given the payload, resolve (patient_id, session_id, prescription_id).
    Prefers explicit patient_id; otherwise derives from session or Rx."""
    patient_id = payload.patient_id
    session_id = payload.session_id
    rx_id = payload.prescription_id
    if not patient_id and session_id:
        s = await db.sessions.find_one({"id": session_id}, {"patient_id": 1})
        if not s:
            raise HTTPException(404, "session not found")
        patient_id = s.get("patient_id")
    if not patient_id and rx_id:
        r = await db.prescriptions.find_one({"id": rx_id}, {"patient_id": 1})
        if not r:
            raise HTTPException(404, "prescription not found")
        patient_id = r.get("patient_id")
    if not patient_id:
        raise HTTPException(400, "patient_id, session_id, or prescription_id required")
    return patient_id, session_id, rx_id


@api.post("/patient-portal/invite")
async def portal_create_invite(
    payload: PortalInvitePayload,
    request: Request,
    x_doctor_id: Optional[str] = Header(default=None),
    x_doctor_name: Optional[str] = Header(default=None),
    user: Optional[User] = Depends(maybe_gate_write),
):
    await PORTAL_INVITE_LIMITER.enforce(request)
    doctor_id = (user.user_id if user else None) or x_doctor_id
    doctor_name = (user.name if user else None) or x_doctor_name

    patient_id, session_id, rx_id = await _resolve_patient_for_invite(payload)
    patient = await db.patients.find_one({"id": patient_id}, {"_id": 0})
    if not patient:
        raise HTTPException(404, "patient not found")

    phone = payload.phone or patient.get("phone")
    if not phone:
        # Still allow issuing the link — doctor can copy it manually
        phone = None

    invite = await portal_svc.create_invite(
        db,
        patient_id=patient_id,
        doctor_id=doctor_id,
        doctor_name=doctor_name,
        phone=phone,
        session_id=session_id,
        prescription_id=rx_id,
        scopes=payload.scopes or portal_svc.ALLOWED_SCOPES,
        ttl_hours=payload.ttl_hours,
        portal_base_url=_portal_base_url(request),
    )
    invite["patient"] = {"id": patient["id"], "name": patient.get("name")}
    return invite


@api.get("/patient-portal/session/{token}")
async def portal_read_session(token: str, request: Request):
    """One-shot payload used by the /portal/:token page — no login needed."""
    await PORTAL_VIEW_LIMITER.enforce(request)
    inv = await portal_svc.resolve_token(db, token)
    if not inv:
        raise HTTPException(404, "link expired or invalid")

    patient = await db.patients.find_one({"id": inv["patient_id"]}, {"_id": 0}) or {}

    # Sessions — either the specific session linked to the invite (if any),
    # or all recent sessions for this patient (timeline mode)
    if inv.get("session_id"):
        sessions_docs = await db.sessions.find(
            {"id": inv["session_id"]}, {"_id": 0}
        ).to_list(1)
    else:
        sessions_docs = await db.sessions.find(
            {"patient_id": inv["patient_id"]}, {"_id": 0}
        ).sort("created_at", -1).limit(10).to_list(10)

    # Prescriptions
    if inv.get("prescription_id"):
        rx_docs = await db.prescriptions.find(
            {"id": inv["prescription_id"]}, {"_id": 0}
        ).to_list(1)
    else:
        rx_docs = await db.prescriptions.find(
            {"patient_id": inv["patient_id"]}, {"_id": 0}
        ).sort("created_at", -1).limit(20).to_list(20)

    # Trim sensitive/big fields
    for s in sessions_docs:
        s.pop("events", None)
        for sp in s.get("speakers", []) or []:
            sp.pop("embedding_centroid", None)

    # Attach segments for the primary session so the summary tab renders text
    primary_session = sessions_docs[0] if sessions_docs else None
    segments = []
    if primary_session:
        segments = await db.transcripts.find(
            {"session_id": primary_session["id"]}, {"_id": 0}
        ).sort([("seq", 1), ("sub_seq", 1)]).to_list(500)

    return {
        "invite": {
            "id": inv["id"],
            "created_at": inv["created_at"],
            "expires_at": inv["expires_at"],
            "doctor_name": inv.get("doctor_name"),
            "view_count": inv.get("view_count", 0),
            "scopes": inv.get("scopes", []),
        },
        "patient": {
            "id": patient.get("id"),
            "name": patient.get("name"),
            "phone": patient.get("phone"),
        },
        "sessions": sessions_docs,
        "prescriptions": rx_docs,
        "primary_segments": segments,
        "primary_session_id": primary_session["id"] if primary_session else None,
        "primary_clinical": (primary_session or {}).get("clinical") or {},
    }


@api.get("/patient-portal/session/{token}/report.pdf")
async def portal_session_pdf(token: str, sid: str):
    inv = await portal_svc.resolve_token(db, token)
    if not inv:
        raise HTTPException(404, "link expired or invalid")
    if "session_report_pdf" not in inv.get("scopes", []):
        raise HTTPException(403, "scope not permitted")

    # Ensure the session belongs to the invite's patient
    s = await db.sessions.find_one({"id": sid, "patient_id": inv["patient_id"]}, {"_id": 0})
    if not s:
        raise HTTPException(404, "session not found for this patient")

    report = await generate_report(sid)
    pdf_bytes = build_report_pdf(report)
    filename = f"cliniq-visit-{sid[:8]}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@api.get("/patient-portal/rx/{token}/{rid}.pdf")
async def portal_rx_pdf(token: str, rid: str):
    inv = await portal_svc.resolve_token(db, token)
    if not inv:
        raise HTTPException(404, "link expired or invalid")
    if "prescription_pdf" not in inv.get("scopes", []):
        raise HTTPException(403, "scope not permitted")

    r = await db.prescriptions.find_one({"id": rid, "patient_id": inv["patient_id"]}, {"_id": 0})
    if not r:
        raise HTTPException(404, "prescription not found for this patient")
    pdf_bytes = build_rx_pdf(r)
    filename = f"cliniq-rx-{rid}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@api.get("/patient-portal/invites/{patient_id}")
async def portal_list_invites(
    patient_id: str,
    x_doctor_id: Optional[str] = Header(default=None),
    user: Optional[User] = Depends(maybe_gate_write),
):
    doctor_id = (user.user_id if user else None) or x_doctor_id
    return await portal_svc.list_invites_for_patient(db, patient_id, doctor_id)


@api.post("/patient-portal/invites/{invite_id}/revoke")
async def portal_revoke_invite(
    invite_id: str,
    x_doctor_id: Optional[str] = Header(default=None),
    user: Optional[User] = Depends(maybe_gate_write),
):
    doctor_id = (user.user_id if user else None) or x_doctor_id
    ok = await portal_svc.revoke(db, invite_id, doctor_id)
    if not ok:
        raise HTTPException(404, "invite not found")
    return {"revoked": invite_id}


# --- OPD (kiosk registration + queue) --------------------------------------------
OTP_SEND_LIMITER = SlidingWindowLimiter(max_hits=6, window_sec=60.0)      # per IP
OPD_REGISTER_LIMITER = SlidingWindowLimiter(max_hits=20, window_sec=300.0)  # per IP


class OtpSendPayload(BaseModel):
    phone: str = Field(min_length=6, max_length=20)


class OtpVerifyPayload(BaseModel):
    phone: str = Field(min_length=6, max_length=20)
    code: str = Field(min_length=4, max_length=8)


class OpdRegisterPayload(BaseModel):
    verify_token: str = Field(min_length=8)
    phone: str = Field(min_length=6, max_length=20)
    id_type: str = Field(min_length=3, max_length=16)
    id_number: str = Field(min_length=3, max_length=40)
    name: str = Field(min_length=2, max_length=120)
    dob: Optional[str] = None
    gender: Optional[str] = None
    address: Optional[str] = None
    complaint: str = Field(min_length=2, max_length=500)
    department: Optional[str] = None
    liveness_passed: bool = False
    liveness_details: Optional[dict] = None


class OpdStatusPatch(BaseModel):
    status: str = Field(min_length=3, max_length=20)
    session_id: Optional[str] = None


@api.post("/opd/otp/send")
async def opd_otp_send(payload: OtpSendPayload, request: Request):
    await OTP_SEND_LIMITER.enforce(request)
    res = await otp_svc.send_otp(db, payload.phone)
    if not res.get("ok"):
        raise HTTPException(400, res.get("error") or "otp send failed")
    return res


@api.post("/opd/otp/verify")
async def opd_otp_verify(payload: OtpVerifyPayload, request: Request):
    await OTP_SEND_LIMITER.enforce(request)  # protect verify too
    res = await otp_svc.verify_otp(db, payload.phone, payload.code)
    if not res.get("ok"):
        raise HTTPException(400, res.get("error") or "otp verify failed")
    return res


@api.post("/opd/register")
async def opd_register(
    payload: OpdRegisterPayload,
    request: Request,
    x_doctor_id: Optional[str] = Header(default=None),
    x_doctor_name: Optional[str] = Header(default=None),
):
    """Kiosk registration — intentionally NOT auth-gated (patient-facing).
    Guarded by: OTP verify_token + rate limit + Aadhaar checksum + liveness."""
    await OPD_REGISTER_LIMITER.enforce(request)
    ok = await otp_svc.consume_verify_token(db, payload.verify_token, payload.phone)
    if not ok:
        raise HTTPException(400, "verify_token invalid or expired — re-verify phone")

    # Fail-fast on malformed ID (Aadhaar Verhoeff / Passport / Voter regex)
    id_type_norm = payload.id_type.lower().strip()
    id_ok, _norm = aadhaar_mod.validate(id_type_norm, payload.id_number)
    if not id_ok:
        friendly = {
            "aadhaar": "Aadhaar number failed checksum — please re-enter",
            "passport": "Passport format looks invalid (letter + 7 digits)",
            "voter": "Voter ID format looks invalid (3 letters + 7 digits)",
        }.get(id_type_norm, "invalid ID number")
        raise HTTPException(400, friendly)
    if not payload.liveness_passed:
        raise HTTPException(400, "liveness check failed — please retake selfie")

    reg = await opd_svc.create_registration(
        db,
        phone=otp_svc._normalize_phone(payload.phone),
        id_type=id_type_norm,
        id_number_raw=payload.id_number,
        name=payload.name,
        dob=payload.dob,
        gender=payload.gender,
        address=payload.address,
        complaint=payload.complaint,
        department=payload.department,
        liveness_passed=payload.liveness_passed,
        liveness_details=payload.liveness_details,
        doctor_id=x_doctor_id,
        doctor_name=x_doctor_name,
    )
    return reg


@api.get("/opd/queue")
async def opd_list_queue(
    date: Optional[str] = None,
    department: Optional[str] = None,
    status: Optional[str] = None,
    x_doctor_id: Optional[str] = Header(default=None),
    user: Optional[User] = Depends(maybe_gate_write),
):
    doctor_id = (user.user_id if user else None) or x_doctor_id
    items = await opd_svc.list_queue(
        db, doctor_id=doctor_id, date=date, department=department, status=status
    )
    stats = await opd_svc.stats_for_date(db, date=date, doctor_id=doctor_id)
    return {"items": items, "stats": stats, "date": date or opd_svc.today_str()}


@api.get("/opd/queue/{registration_id}")
async def opd_get_registration(registration_id: str):
    reg = await opd_svc.get_registration(db, registration_id)
    if not reg:
        raise HTTPException(404, "registration not found")
    # Patient-facing lookup by token — hide the id_hash
    reg.pop("id_hash", None)
    return reg


@api.patch("/opd/queue/{registration_id}")
async def opd_update_status(
    registration_id: str,
    payload: OpdStatusPatch,
    x_doctor_id: Optional[str] = Header(default=None),
    user: Optional[User] = Depends(maybe_gate_write),
):
    doctor_id = (user.user_id if user else None) or x_doctor_id
    reg = await opd_svc.update_status(
        db,
        registration_id=registration_id,
        status=payload.status,
        doctor_id=doctor_id,
        session_id=payload.session_id,
    )
    if not reg:
        raise HTTPException(400, "invalid status or registration not found")
    return reg


@api.post("/opd/queue/{registration_id}/start-consultation")
async def opd_start_consultation(
    registration_id: str,
    x_doctor_id: Optional[str] = Header(default=None),
    x_doctor_name: Optional[str] = Header(default=None),
    user: Optional[User] = Depends(maybe_gate_write),
):
    """Convenience: mark 'in-consult' + spawn a linked live Session in one call."""
    reg = await opd_svc.get_registration(db, registration_id)
    if not reg:
        raise HTTPException(404, "registration not found")

    doctor_id = (user.user_id if user else None) or x_doctor_id or reg.get("doctor_id")
    doctor_name = (user.name if user else None) or x_doctor_name or reg.get("doctor_name")

    sid = str(uuid.uuid4())
    sdoc = {
        "id": sid,
        "title": f"OPD {reg.get('token_display') or reg.get('token_number')} · {reg.get('name')}",
        "patient_name": reg.get("name"),
        "patient_key": patient_key(reg.get("name")),
        "patient_id": reg.get("patient_id"),
        "status": "active",
        "created_at": now_iso(),
        "ended_at": None,
        "speakers": [],
        "speaker_counter": 0,
        "events": [],
        "use_saved_profiles": False,
        "doctor_id": doctor_id,
        "doctor_name": doctor_name,
        "opd_registration_id": registration_id,
    }
    await db.sessions.insert_one(sdoc)
    await opd_svc.update_status(
        db, registration_id=registration_id, status="in-consult",
        doctor_id=doctor_id, session_id=sid,
    )
    return {"session_id": sid, "registration_id": registration_id}


# --- Staff & Departments (admin only) --------------------------------------------
class DepartmentPayload(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    code: Optional[str] = None
    head_staff_id: Optional[str] = None
    description: Optional[str] = None


class DepartmentPatch(BaseModel):
    name: Optional[str] = None
    head_staff_id: Optional[str] = None
    description: Optional[str] = None


class StaffPayload(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: str = Field(min_length=3, max_length=200)
    role: str = "doctor"
    specialty: Optional[str] = None
    department_id: Optional[str] = None
    phone: Optional[str] = None
    dob: Optional[str] = None
    gender: Optional[str] = None
    address: Optional[str] = None
    avatar_url: Optional[str] = None
    experience_years: Optional[int] = None
    status: Optional[str] = "available"
    schedule: Optional[dict] = None
    notes: Optional[str] = None


class StaffPatch(BaseModel):
    name: Optional[str] = None
    role: Optional[str] = None
    specialty: Optional[str] = None
    department_id: Optional[str] = None
    phone: Optional[str] = None
    dob: Optional[str] = None
    gender: Optional[str] = None
    address: Optional[str] = None
    avatar_url: Optional[str] = None
    experience_years: Optional[int] = None
    status: Optional[str] = None
    schedule: Optional[dict] = None
    notes: Optional[str] = None


@api.get("/departments")
async def list_departments(user: Optional[User] = Depends(optional_user)):
    return await dept_svc.list_departments(db)


@api.post("/departments")
async def create_department(payload: DepartmentPayload, user: User = Depends(require_admin)):
    try:
        return await dept_svc.create_department(db, payload.model_dump(exclude_none=True))
    except ValueError as e:
        raise HTTPException(400, str(e))


@api.patch("/departments/{dep_id}")
async def update_department(dep_id: str, payload: DepartmentPatch, user: User = Depends(require_admin)):
    doc = await dept_svc.update_department(db, dep_id, payload.model_dump(exclude_none=True))
    if not doc:
        raise HTTPException(404, "department not found")
    return doc


@api.delete("/departments/{dep_id}")
async def delete_department(dep_id: str, user: User = Depends(require_admin)):
    try:
        ok = await dept_svc.delete_department(db, dep_id)
    except ValueError as e:
        raise HTTPException(400, str(e))
    if not ok:
        raise HTTPException(404, "department not found")
    return {"deleted": dep_id}


@api.get("/staff")
async def list_staff(
    role: Optional[str] = None,
    department_id: Optional[str] = None,
    status: Optional[str] = None,
    q: Optional[str] = None,
    limit: int = 200,
    skip: int = 0,
    user: User = Depends(require_user),
):
    """Any authenticated user can list staff (needed for pickers etc.). Sensitive
    fields (address, notes) are stripped unless the caller is admin."""
    items, total = await staff_svc.list_staff(
        db, role=role, department_id=department_id, status=status,
        query=q, limit=min(limit, 500), skip=max(0, skip),
    )
    if user.role != "admin":
        for it in items:
            it.pop("address", None)
            it.pop("notes", None)
            it.pop("dob", None)
    return {"items": items, "total": total}


@api.get("/staff/{staff_id}")
async def get_staff(staff_id: str, user: User = Depends(require_user)):
    doc = await staff_svc.get_staff(db, staff_id)
    if not doc:
        raise HTTPException(404, "staff not found")
    if user.role != "admin" and user.staff_id != staff_id:
        for f in ("address", "notes", "dob"):
            doc.pop(f, None)
    stats = await staff_svc.compute_stats(db, doc)
    return {"staff": doc, "stats": stats}


@api.post("/staff")
async def create_staff(payload: StaffPayload, user: User = Depends(require_admin)):
    try:
        return await staff_svc.create_staff(db, payload=payload.model_dump(exclude_none=True), created_by=user.user_id)
    except ValueError as e:
        raise HTTPException(400, str(e))


@api.patch("/staff/{staff_id}")
async def update_staff(staff_id: str, payload: StaffPatch, user: User = Depends(require_admin)):
    try:
        doc = await staff_svc.update_staff(db, staff_id, payload.model_dump(exclude_none=True))
    except ValueError as e:
        raise HTTPException(400, str(e))
    if not doc:
        raise HTTPException(404, "staff not found")
    return doc


@api.delete("/staff/{staff_id}")
async def delete_staff(staff_id: str, user: User = Depends(require_admin)):
    ok = await staff_svc.delete_staff(db, staff_id)
    if not ok:
        raise HTTPException(404, "staff not found")
    return {"deleted": staff_id}


# --- Wire up ---------------------------------------------------------------------
app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def ensure_indexes():
    """Idempotent index creation. Motor's create_index is a no-op when the
    index already exists with the same spec."""
    try:
        await db.opd_registrations.create_index(
            [("date", 1), ("department", 1), ("status", 1), ("token_number", 1)],
            name="opd_queue_lookup",
        )
        await db.opd_registrations.create_index(
            [("id_hash", 1), ("doctor_id", 1)],
            name="opd_dedupe_by_id",
        )
        await db.opd_counters.create_index([("key", 1)], unique=True, name="opd_counter_key")
        await db.otp_codes.create_index([("phone", 1), ("consumed", 1)], name="otp_lookup")
        await db.otp_verify_tokens.create_index([("token", 1)], unique=True, name="otp_verify_token")
        await db.staff.create_index([("email", 1)], unique=True, name="staff_email_unique")
        await db.staff.create_index([("user_id", 1)], name="staff_user_id")
        await db.staff.create_index([("role", 1), ("status", 1)], name="staff_role_status")
        await db.departments.create_index([("code", 1)], unique=True, name="dept_code_unique")
        # Seed default departments once, so the OPD kiosk keeps working
        try:
            await dept_svc.seed_defaults(db)
        except Exception as e:  # pragma: no cover
            log.warning("dept seed skipped: %s", e)
    except Exception as e:  # pragma: no cover
        log.warning("index creation skipped: %s", e)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
