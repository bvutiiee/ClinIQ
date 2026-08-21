"""CliniQ backend tests (iteration 2)

Covers:
- Health / Session CRUD
- Sub-window diarization inside a mixed chunk
- Whisper hint_language='en'
- Concurrent chunk uploads (atomic speaker allocation)
- Speaker rename after new response shape
- Report + PDF export
- Tiny audio short-circuit

NOTE: pytest-xdist --dist loadscope pins each CLASS to a single worker; keep
all shared-session tests inside ONE class (TestFullFlow).
"""
from __future__ import annotations

import concurrent.futures as futures
import os
import pathlib
import subprocess
import uuid

import pytest
import requests

# --- Config ---------------------------------------------------------------
def _load_frontend_env_url() -> str:
    env_path = pathlib.Path("/app/frontend/.env")
    for line in env_path.read_text().splitlines():
        if line.startswith("REACT_APP_BACKEND_URL="):
            return line.split("=", 1)[1].strip().strip('"')
    raise RuntimeError("REACT_APP_BACKEND_URL missing")


BASE_URL = _load_frontend_env_url().rstrip("/")
API = f"{BASE_URL}/api"

# --- Audio fixtures -------------------------------------------------------
AUDIO_A = "/tmp/spk1_16k.wav"       # doctor voice
AUDIO_B = "/tmp/spk2_16k.wav"       # patient voice
AUDIO_C = "/tmp/spk1b_16k.wav"      # same voice as A (re-id)
AUDIO_MIXED = "/tmp/mixed_16k.wav"  # A+B concatenated
SILENCE = "/tmp/silence_16k.wav"
TINY = "/tmp/tiny_16k.wav"           # <0.4s WAV


def _run(cmd, check=True):
    return subprocess.run(cmd, check=check, capture_output=True)


def _espeak_to_16k(voice, text, tmp, out):
    _run(["espeak-ng", "-v", voice,
          "-s", "150",
          text, "-w", tmp])
    _run(["ffmpeg", "-y", "-i", tmp, "-ac", "1", "-ar", "16000", out])


def _ensure_wavs():
    if not os.path.exists(AUDIO_A):
        _espeak_to_16k(
            "en-us",
            "Doctor speaking here. Patient please describe your symptoms slowly. "
            "Take a deep breath and tell me when the pain started.",
            "/tmp/a_raw.wav", AUDIO_A,
        )
    if not os.path.exists(AUDIO_B):
        # female-ish, different pitch/speed to be a distinct voice
        _run(["espeak-ng", "-v", "en+f3", "-s", "130", "-p", "80",
              "I have had chest pain since last night and I cannot sleep. "
              "The pain gets worse when I lie down flat on the bed.",
              "-w", "/tmp/b_raw.wav"])
        _run(["ffmpeg", "-y", "-i", "/tmp/b_raw.wav", "-ac", "1", "-ar", "16000", AUDIO_B])
    if not os.path.exists(AUDIO_C):
        _espeak_to_16k(
            "en-us",
            "Additionally the doctor is speaking now with more instructions "
            "about your medication schedule and follow up visit.",
            "/tmp/c_raw.wav", AUDIO_C,
        )
    if not os.path.exists(AUDIO_MIXED):
        _run(["ffmpeg", "-y", "-i", AUDIO_A, "-i", AUDIO_B,
              "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1[out]",
              "-map", "[out]", "-ac", "1", "-ar", "16000", AUDIO_MIXED])
    if not os.path.exists(SILENCE):
        _run(["ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono",
              "-t", "2", SILENCE])
    if not os.path.exists(TINY):
        # 0.2s of silence
        _run(["ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono",
              "-t", "0.2", TINY])


try:
    _ensure_wavs()
    _AUDIO_READY = True
except FileNotFoundError:
    # espeak-ng / ffmpeg not present; audio-based tests will be skipped
    _AUDIO_READY = False

_needs_audio = pytest.mark.skipif(not _AUDIO_READY, reason="audio tools (espeak-ng/ffmpeg) not installed")

@pytest.fixture(scope="module")
def _seeded_test_token():
    """Seed a test user + session_token directly in Mongo so tests can pass
    Authorization: Bearer <token> without going through the Emergent OAuth flow.
    Auto-cleaned at end of module."""
    from pymongo import MongoClient
    import os, uuid, datetime, time
    mongo_url = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
    dbname = os.environ.get("DB_NAME", "cliniq")
    client = MongoClient(mongo_url)
    db = client[dbname]
    user_id = f"user_test_apiclient_{int(time.time())}"
    token = f"test_token_apiclient_{uuid.uuid4().hex[:12]}"
    db.users.insert_one({
        "user_id": user_id,
        "email": f"apiclient.{user_id}@test.example",
        "name": "Test API Client",
        "picture": None,
        "created_at": datetime.datetime.utcnow().isoformat() + "Z",
    })
    db.user_sessions.insert_one({
        "user_id": user_id,
        "session_token": token,
        "expires_at": datetime.datetime.utcnow() + datetime.timedelta(days=1),
        "created_at": datetime.datetime.utcnow(),
    })
    yield {"user_id": user_id, "token": token}
    db.user_sessions.delete_one({"session_token": token})
    db.users.delete_one({"user_id": user_id})
    client.close()


@pytest.fixture(scope="module")
def api_client(_seeded_test_token):
    """Bearer-authenticated session. Works whether AUTH_REQUIRED is on or off."""
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {_seeded_test_token['token']}"})
    return s


@pytest.fixture(scope="module")
def session_id(api_client):
    r = api_client.post(f"{API}/sessions",
                        json={"title": "TEST_diar_v2", "patient_name": "TEST_Anitha"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["status"] == "active"
    return d["id"]


def _upload_chunk(api_client, sid, wav_path, seq, hint_language=None):
    with open(wav_path, "rb") as f:
        files = {"audio": ("chunk.wav", f, "audio/wav")}
        data = {"seq": str(seq)}
        if hint_language:
            data["hint_language"] = hint_language
        r = api_client.post(f"{API}/sessions/{sid}/chunk",
                            files=files, data=data, timeout=180)
    return r


# --- Health & session-shape (independent) ---------------------------------
class TestHealthAndSession:
    def test_health(self, api_client):
        r = api_client.get(f"{API}/health")
        assert r.status_code == 200
        d = r.json()
        assert d["status"] == "ok"

    def test_create_session_shape(self, api_client):
        r = api_client.post(f"{API}/sessions",
                            json={"title": "TEST_basic", "patient_name": "TEST_pat"})
        assert r.status_code == 200
        d = r.json()
        assert d["title"] == "TEST_basic"
        assert d["patient_name"] == "TEST_pat"
        assert d["status"] == "active"
        uuid.UUID(d["id"])
        assert "_id" not in d
        assert d["speakers"] == []
        assert d["events"] == []
        assert d.get("speaker_counter", 0) == 0

    def test_create_session_no_body(self, api_client):
        r = api_client.post(f"{API}/sessions", json={})
        assert r.status_code == 200
        d = r.json()
        assert d["title"] == "Consultation"
        assert d["patient_name"] is None

    def test_list_sessions_has_segment_count(self, api_client):
        r = api_client.get(f"{API}/sessions")
        assert r.status_code == 200
        items = r.json()
        assert isinstance(items, list) and len(items) > 0
        for it in items[:5]:
            assert "segment_count" in it
            assert "id" in it
            assert "_id" not in it

    def test_get_session_404(self, api_client):
        r = api_client.get(f"{API}/sessions/does-not-exist-xyz")
        assert r.status_code == 404


# --- Full diarization + rename + report + end + PDF (SHARED SESSION) ------
@_needs_audio
class TestFullFlow:
    def test_01_silence_chunk_skipped(self, api_client, session_id):
        r = _upload_chunk(api_client, session_id, SILENCE, seq=0)
        assert r.status_code == 200
        d = r.json()
        assert d.get("skipped") in ("no_speech", "too_short"), d
        assert d.get("segments") == []

    def test_02_tiny_chunk_too_short(self, api_client, session_id):
        r = _upload_chunk(api_client, session_id, TINY, seq=0)
        assert r.status_code == 200
        d = r.json()
        assert d.get("skipped") == "too_short", d
        assert d.get("segments") == []

    def test_03_first_chunk_creates_doctor(self, api_client, session_id):
        r = _upload_chunk(api_client, session_id, AUDIO_A, seq=1, hint_language="en")
        assert r.status_code == 200, r.text
        d = r.json()
        assert isinstance(d.get("segments"), list) and len(d["segments"]) >= 1, d
        assert "sp_1" in d.get("new_speakers", []), d
        seg = d["segments"][0]
        assert seg["speaker_id"] == "sp_1"
        assert seg["speaker_label"] == "Doctor"
        assert "sub_seq" in seg
        assert isinstance(seg["text"], str) and len(seg["text"]) > 0
        assert seg["language"] == "english"
        assert len(d["speakers"]) == 1
        assert d["speakers"][0]["label"] == "Doctor"

    def test_04_mixed_chunk_creates_two_speakers(self, api_client, session_id):
        """Send a chunk containing voice A concatenated with voice B.
        The already-known sp_1 (Doctor) should be re-identified for the A part;
        sp_2 (Patient) should be allocated for the B part → total distinct
        speakers in segments >= 2.
        """
        r = _upload_chunk(api_client, session_id, AUDIO_MIXED, seq=2, hint_language="en")
        assert r.status_code == 200, r.text
        d = r.json()
        segs = d.get("segments") or []
        assert len(segs) >= 2, f"expected >=2 sub-segments, got {segs}"
        ids = {s["speaker_id"] for s in segs}
        assert "sp_1" in ids and "sp_2" in ids, ids
        # sp_2 should be a freshly-allocated speaker in this chunk
        assert "sp_2" in d.get("new_speakers", []), d
        # sub_seq present and monotonically 0,1,...
        sub_seqs = [s["sub_seq"] for s in segs]
        assert sub_seqs == list(range(len(sub_seqs))), sub_seqs
        # bounds within audio duration
        dur = d["duration"]
        for s in segs:
            assert 0 <= s["start"] <= s["end"] <= dur + 0.5, s

    def test_05_single_A_after_B_reids_doctor(self, api_client, session_id):
        r = _upload_chunk(api_client, session_id, AUDIO_C, seq=3, hint_language="en")
        assert r.status_code == 200, r.text
        d = r.json()
        segs = d.get("segments") or []
        assert len(segs) == 1, f"expected 1 segment for single voice, got {segs}"
        assert segs[0]["speaker_id"] == "sp_1", segs[0]
        assert d.get("new_speakers") == [], d

    def test_06_hint_language_english(self, api_client, session_id):
        """Verify hint_language='en' is honoured and returned language is english."""
        r = _upload_chunk(api_client, session_id, AUDIO_B, seq=4, hint_language="en")
        assert r.status_code == 200, r.text
        d = r.json()
        segs = d.get("segments") or []
        # Whisper may return one or more segments for voice B, but each language must be english
        assert segs, d
        for s in segs:
            assert s.get("language") == "english", s

    def test_07_chunk_on_missing_session_404(self, api_client):
        with open(AUDIO_A, "rb") as f:
            files = {"audio": ("chunk.wav", f, "audio/wav")}
            r = api_client.post(f"{API}/sessions/nonexistent-abc/chunk",
                                files=files, data={"seq": "0"})
        assert r.status_code == 404

    def test_08_rename_speaker(self, api_client, session_id):
        r = api_client.patch(
            f"{API}/sessions/{session_id}/speakers/sp_1",
            json={"label": "Nurse Priya"},
        )
        assert r.status_code == 200
        assert r.json()["label"] == "Nurse Priya"
        s = api_client.get(f"{API}/sessions/{session_id}").json()
        lbl = {sp["speaker_id"]: sp["label"] for sp in s["speakers"]}
        assert lbl["sp_1"] == "Nurse Priya"

    def test_09_rename_missing_speaker_404(self, api_client, session_id):
        r = api_client.patch(
            f"{API}/sessions/{session_id}/speakers/sp_999",
            json={"label": "X"},
        )
        assert r.status_code == 404

    def test_10_get_session_sorted_by_seq_then_subseq(self, api_client, session_id):
        r = api_client.get(f"{API}/sessions/{session_id}")
        assert r.status_code == 200
        segs = r.json()["segments"]
        assert len(segs) > 0
        # Sorted ascending (seq, sub_seq)
        keys = [(s["seq"], s.get("sub_seq", 0)) for s in segs]
        assert keys == sorted(keys), keys

    def test_11_generate_report(self, api_client, session_id):
        r = api_client.post(f"{API}/sessions/{session_id}/report")
        assert r.status_code == 200, r.text
        d = r.json()
        for k in ("speakers", "timeline", "grouped_transcript",
                  "languages_detected", "segment_count"):
            assert k in d, f"missing {k}"
        joined = [e for e in d["timeline"] if e.get("type") == "speaker_joined"]
        assert len(joined) >= 2
        # Grouped utterances should be sorted by (seq, sub_seq)
        for g in d["grouped_transcript"]:
            keys = [(u["seq"], u.get("sub_seq", 0)) for u in g["utterances"]]
            assert keys == sorted(keys), (g["speaker_id"], keys)
        labels = {sp["speaker_id"]: sp["label"] for sp in d["speakers"]}
        assert labels.get("sp_1") == "Nurse Priya"

    def test_12_pdf_report_download(self, api_client, session_id):
        r = api_client.get(f"{API}/sessions/{session_id}/report.pdf", timeout=60)
        assert r.status_code == 200, r.text[:200]
        assert r.headers.get("content-type", "").startswith("application/pdf")
        body = r.content
        assert body[:5] == b"%PDF-", body[:20]
        assert len(body) > 1024, f"PDF suspiciously small: {len(body)} bytes"

    def test_13_end_session(self, api_client, session_id):
        r = api_client.post(f"{API}/sessions/{session_id}/end")
        assert r.status_code == 200
        assert r.json()["status"] == "ended"
        s = api_client.get(f"{API}/sessions/{session_id}").json()
        assert s["status"] == "ended"

    def test_14_chunk_on_ended_session_rejected(self, api_client, session_id):
        r = _upload_chunk(api_client, session_id, AUDIO_A, seq=99)
        assert r.status_code == 400

    def test_15_end_nonexistent_404(self, api_client):
        r = api_client.post(f"{API}/sessions/no-such-xyz/end")
        assert r.status_code == 404


# --- Iteration 4: Clinical AI extraction + Summary ------------------------
# Uses monkeypatch to inject deterministic canned LLM output. A real LLM
# smoke test is included but marked `@pytest.mark.slow` (opt-in via `-m slow`).

CANNED_EXTRACTION = {
    "diagnosis": "Suspected viral fever",
    "symptoms": [
        {"name": "Fever", "onset": "since yesterday", "confirmed": True},
        {"name": "Headache", "onset": "this morning", "confirmed": True},
    ],
    "prescribed_meds": [
        {"name": "Paracetamol", "dose": "500mg", "note": "TID after food"},
    ],
    "potential_concerns": [
        {"title": "Review Hydration Status", "detail": "Ensure adequate oral fluids."},
    ],
    "recommended_questions": [
        "Any travel history in the past 14 days?",
        "Any recent contact with sick individuals?",
    ],
    "missing_parameters": [
        "Blood Pressure not recorded",
        "Heart Rate not recorded",
    ],
    "compliance_score": 55,
    "risk_level": "Low",
    "allergies": [],
    "summary_note": "Short febrile illness, monitor and hydrate.",
    "extracted_at": "2026-01-01T00:00:05+00:00",
}


def _read_backend_env() -> dict:
    """Load /app/backend/.env values needed by direct-mongo seeding."""
    env_path = pathlib.Path("/app/backend/.env")
    out = {}
    for line in env_path.read_text().splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip().strip('"')
    return out


def _seed_session_with_transcripts(sid: str, with_clinical: bool = False):
    """Seed 2 English utterances (doctor + patient) + optional canned clinical
    directly into Mongo so we don't need to run the audio pipeline.
    """
    from pymongo import MongoClient
    env = _read_backend_env()
    mongo = MongoClient(env["MONGO_URL"])
    db = mongo[env["DB_NAME"]]
    db.sessions.update_one(
        {"id": sid},
        {
            "$push": {"speakers": {"$each": [
                {"speaker_id": "sp_1", "label": "Doctor", "embedding_centroid": [], "sample_count": 1},
                {"speaker_id": "sp_2", "label": "Patient", "embedding_centroid": [], "sample_count": 1},
            ]}},
            "$set": {"speaker_counter": 2, **({"clinical": dict(CANNED_EXTRACTION)} if with_clinical else {})},
        },
    )
    db.transcripts.insert_many([
        {
            "id": str(uuid.uuid4()), "session_id": sid, "seq": 0, "sub_seq": 0,
            "speaker_id": "sp_1", "speaker_label": "Doctor",
            "text": "Please describe when the fever started.",
            "language": "english", "start": 0.0, "end": 3.0, "duration": 3.0,
            "similarity": 0.9, "overlap": False,
            "created_at": "2026-01-01T00:00:00+00:00",
        },
        {
            "id": str(uuid.uuid4()), "session_id": sid, "seq": 0, "sub_seq": 1,
            "speaker_id": "sp_2", "speaker_label": "Patient",
            "text": "I have had fever and headache since yesterday.",
            "language": "english", "start": 3.0, "end": 7.0, "duration": 4.0,
            "similarity": 0.9, "overlap": False,
            "created_at": "2026-01-01T00:00:01+00:00",
        },
        {
            "id": str(uuid.uuid4()), "session_id": sid, "seq": 1, "sub_seq": 0,
            "speaker_id": "sp_1", "speaker_label": "Doctor",
            "text": "मुझे और जानकारी चाहिए।",  # Hindi utterance
            "language": "hindi", "start": 7.0, "end": 9.0, "duration": 2.0,
            "similarity": 0.9, "overlap": False,
            "created_at": "2026-01-01T00:00:02+00:00",
        },
    ])
    mongo.close()


class TestSummaryAndCallouts:
    """Test /summary shape, language_mix, and ai_detected callouts against
    seeded transcripts + a canned clinical dict on the session doc (no LLM call).
    """

    @classmethod
    @pytest.fixture(scope="class")
    def seeded_sid(cls, api_client):  # noqa: N805 - class-scoped fixture uses cls
        r = api_client.post(f"{API}/sessions",
                            json={"title": "TEST_summary_seeded", "patient_name": "TEST_John"})
        assert r.status_code == 200
        sid = r.json()["id"]
        _seed_session_with_transcripts(sid, with_clinical=True)
        return sid

    def test_summary_missing_session_404(self, api_client):
        r = api_client.get(f"{API}/sessions/no-such-abc/summary")
        assert r.status_code == 404

    def test_summary_shape(self, api_client, seeded_sid):
        r = api_client.get(f"{API}/sessions/{seeded_sid}/summary")
        assert r.status_code == 200, r.text
        d = r.json()
        assert set(d.keys()) >= {"session", "segments", "language_mix", "clinical"}
        assert d["session"]["id"] == seeded_sid
        assert isinstance(d["segments"], list) and len(d["segments"]) == 3
        assert d["clinical"]["diagnosis"] == "Suspected viral fever"

    def test_summary_ai_callouts(self, api_client, seeded_sid):
        r = api_client.get(f"{API}/sessions/{seeded_sid}/summary")
        segs = r.json()["segments"]
        patient_seg = next(s for s in segs if s["speaker_id"] == "sp_2")
        assert "ai_detected" in patient_seg
        det = {x.lower() for x in patient_seg["ai_detected"]}
        assert "fever" in det and "headache" in det
        # Doctor's line ("...when the fever started") also mentions Fever
        doctor_seg = next(s for s in segs if s["speaker_id"] == "sp_1" and s["seq"] == 0)
        assert "ai_detected" in doctor_seg
        assert any(x.lower() == "fever" for x in doctor_seg["ai_detected"])
        # Hindi doctor line does NOT mention symptom names in latin — no ai_detected
        hindi_seg = next(s for s in segs if s["seq"] == 1)
        assert "ai_detected" not in hindi_seg or not hindi_seg["ai_detected"]

    def test_summary_language_mix(self, api_client, seeded_sid):
        r = api_client.get(f"{API}/sessions/{seeded_sid}/summary")
        lm = r.json()["language_mix"]
        assert isinstance(lm, list) and len(lm) == 2
        # sorted by percent desc
        assert lm[0]["percent"] >= lm[1]["percent"]
        codes = {x["code"] for x in lm}
        assert codes == {"english", "hindi"}
        # english has 2/3 ~ 66.7%, hindi 1/3 ~ 33.3%
        by = {x["code"]: x for x in lm}
        assert 60 <= by["english"]["percent"] <= 70
        assert 30 <= by["hindi"]["percent"] <= 40
        total = sum(x["percent"] for x in lm)
        assert 99.0 <= total <= 101.0
        for item in lm:
            assert set(item.keys()) >= {"code", "count", "percent"}


class TestExtractEntitiesEndpoint:
    """/api/sessions/{id}/extract-entities lifecycle. The empty-session case
    short-circuits without hitting the LLM (fast+deterministic).
    """

    def test_extract_missing_session_404(self, api_client):
        r = api_client.post(f"{API}/sessions/no-such-session-xyz/extract-entities")
        assert r.status_code == 404

    def test_extract_empty_session_returns_defaults(self, api_client):
        """Session with zero segments — extractor short-circuits with defaults."""
        r = api_client.post(f"{API}/sessions",
                            json={"title": "TEST_extract_empty", "patient_name": "TEST_e"})
        assert r.status_code == 200
        sid = r.json()["id"]

        r2 = api_client.post(f"{API}/sessions/{sid}/extract-entities", timeout=30)
        assert r2.status_code == 200, r2.text
        d = r2.json()
        assert d["diagnosis"] == ""
        assert d["symptoms"] == []
        assert d["prescribed_meds"] == []
        assert d["compliance_score"] == 0
        assert d["risk_level"] == "Low"
        assert d["allergies"] == []
        assert isinstance(d["missing_parameters"], list) and len(d["missing_parameters"]) >= 1
        assert "extracted_at" in d and d["extracted_at"]

        # Persisted on session
        s = api_client.get(f"{API}/sessions/{sid}").json()
        assert s.get("clinical", {}).get("compliance_score") == 0


@pytest.mark.slow
class TestClinicalAIRealLLM:
    """Opt-in real LLM smoke test. Run with: pytest -m slow"""

    def test_real_llm_extraction(self, api_client):
        r = api_client.post(f"{API}/sessions",
                            json={"title": "TEST_real_llm", "patient_name": "TEST_Ravi"})
        assert r.status_code == 200
        sid = r.json()["id"]
        _seed_session_with_transcripts(sid, with_clinical=False)
        r2 = api_client.post(f"{API}/sessions/{sid}/extract-entities", timeout=60)
        assert r2.status_code == 200, r2.text
        d = r2.json()
        assert "diagnosis" in d and "symptoms" in d
        assert 0 <= d["compliance_score"] <= 100
        assert d["risk_level"] in ("Low", "Medium", "High")
        assert "extracted_at" in d


# --- Concurrency: atomic speaker allocation --------------------------------
@_needs_audio
class TestConcurrentChunks:
    def test_concurrent_uploads_no_duplicate_speaker_ids(self, api_client):
        """Send 3 chunks (A, B, C) in parallel to the SAME session.
        Verify:
          - all new speaker ids are unique
          - speaker_counter matches len(speakers)
        """
        r = api_client.post(f"{API}/sessions",
                            json={"title": "TEST_concurrent", "patient_name": "TEST_c"})
        assert r.status_code == 200
        sid = r.json()["id"]

        def _fire(path, seq):
            # Each worker uses its own Session to avoid connection contention
            s = requests.Session()
            return _upload_chunk(s, sid, path, seq, hint_language="en")

        # A, B, C fired in parallel
        jobs = [(AUDIO_A, 1), (AUDIO_B, 2), (AUDIO_C, 3)]
        with futures.ThreadPoolExecutor(max_workers=3) as ex:
            results = list(ex.map(lambda j: _fire(*j), jobs))

        for r in results:
            assert r.status_code == 200, r.text[:200]

        # Post-condition: session speakers all have unique speaker_ids
        s = api_client.get(f"{API}/sessions/{sid}").json()
        ids = [sp["speaker_id"] for sp in s["speakers"]]
        assert len(ids) == len(set(ids)), f"duplicate speaker ids: {ids}"
        # speaker_counter monotonically increased
        assert s.get("speaker_counter", 0) == len(s["speakers"])
        # At least 2 speakers should have been allocated (A vs B)
        assert len(ids) >= 2, ids


# =========================================================================
# Iteration 5: Patient Timelines + Prescriptions (first-class)
# =========================================================================

def _mongo():
    from pymongo import MongoClient
    env = _read_backend_env()
    m = MongoClient(env["MONGO_URL"])
    return m, m[env["DB_NAME"]]


class TestPatientKeyAndTimelines:
    """Slugified patient_key on sessions + /api/patients aggregation."""

    def test_session_patient_key_slugified(self, api_client):
        r = api_client.post(f"{API}/sessions",
                            json={"title": "TEST_pk", "patient_name": "Anitha Kumar"})
        assert r.status_code == 200
        d = r.json()
        assert d["patient_key"] == "anitha-kumar"

    def test_session_patient_key_complex_slug(self, api_client):
        r = api_client.post(f"{API}/sessions",
                            json={"title": "TEST_pk2", "patient_name": "Rohit K. Verma"})
        assert r.status_code == 200
        assert r.json()["patient_key"] == "rohit-k-verma"

    def test_session_patient_key_null_when_no_name(self, api_client):
        r = api_client.post(f"{API}/sessions", json={"title": "TEST_pk_none"})
        assert r.status_code == 200
        assert r.json()["patient_key"] is None

    def test_patients_aggregates_two_sessions_same_key(self, api_client):
        # Use unique name so re-runs don't accumulate visit_count
        pk_name = f"TEST_PT_Rohit_Verma_{uuid.uuid4().hex[:6]}"
        # Create two sessions for the same patient
        s1 = api_client.post(f"{API}/sessions",
                             json={"title": "TEST_v1", "patient_name": pk_name}).json()
        s2 = api_client.post(f"{API}/sessions",
                             json={"title": "TEST_v2", "patient_name": pk_name}).json()
        pk = s1["patient_key"]
        assert pk == s2["patient_key"]

        # Seed canned clinical on both sessions with pymongo
        mongo, db = _mongo()
        try:
            db.sessions.update_one({"id": s1["id"]}, {"$set": {"clinical": {
                "diagnosis": "Viral fever",
                "symptoms": [{"name": "Fever", "onset": "yesterday", "confirmed": True}],
                "prescribed_meds": [{"name": "Paracetamol", "dose": "500mg"}],
                "allergies": ["Penicillin"],
                "potential_concerns": [{"title": "Hydration", "detail": "Check fluids"}],
                "compliance_score": 60, "risk_level": "Low",
            }}})
            db.sessions.update_one({"id": s2["id"]}, {"$set": {"clinical": {
                "diagnosis": "Recovering",
                "symptoms": [{"name": "Fever", "onset": "resolving", "confirmed": True}],
                "prescribed_meds": [{"name": "Cough Syrup", "dose": "10ml"}],
                "allergies": [], "potential_concerns": [],
                "compliance_score": 70, "risk_level": "Low",
            }}})
        finally:
            mongo.close()

        # /api/patients — aggregate row
        lp = api_client.get(f"{API}/patients")
        assert lp.status_code == 200
        rows = lp.json()
        row = next((x for x in rows if x["patient_key"] == pk), None)
        assert row is not None, f"patient row not found for pk={pk}"
        assert row["patient_name"] == pk_name
        assert row["visit_count"] == 2
        assert row["first_visit_at"] and row["last_visit_at"]
        assert row["latest_diagnosis"] in ("Viral fever", "Recovering")

        # /api/patients/{pk} — timeline detail
        det = api_client.get(f"{API}/patients/{pk}")
        assert det.status_code == 200, det.text
        d = det.json()
        assert d["patient_key"] == pk
        assert d["visit_count"] == 2
        assert len(d["sessions"]) == 2
        # sessions sorted desc by created_at
        assert d["sessions"][0]["created_at"] >= d["sessions"][1]["created_at"]
        # each session has segment_count
        for s in d["sessions"]:
            assert "segment_count" in s

        agg = d["aggregate"]
        # Fever counted twice
        fever = next((x for x in agg["symptoms"] if x["name"] == "Fever"), None)
        assert fever is not None and fever["count"] == 2, agg["symptoms"]
        # Both meds present (each count=1)
        med_names = {m["name"] for m in agg["meds"]}
        assert {"Paracetamol", "Cough Syrup"}.issubset(med_names)
        # Allergies deduped
        assert "Penicillin" in agg["allergies"]
        # Diagnoses collected
        assert len(agg["diagnoses"]) == 2
        # Concerns collected
        assert any(c["title"] == "Hydration" for c in agg["concerns"])

    def test_patients_excludes_null_patient_name(self, api_client):
        # Create a session without patient_name → should not appear in /patients
        r = api_client.post(f"{API}/sessions", json={"title": "TEST_no_name"})
        sid = r.json()["id"]
        lp = api_client.get(f"{API}/patients").json()
        for row in lp:
            assert row["patient_key"] is not None
        # Session exists in list but no patient_key
        detail = api_client.get(f"{API}/sessions/{sid}").json()
        assert detail["patient_key"] is None

    def test_patient_timeline_404(self, api_client):
        r = api_client.get(f"{API}/patients/no-such-patient-xyz")
        assert r.status_code == 404


class TestPrescriptions:
    """CRUD, draft-from-session, PDF."""

    @classmethod
    @pytest.fixture(scope="class")
    def created_rid(cls, api_client):  # noqa: N805 - class-scoped fixture uses cls
        payload = {
            "patient_name": "TEST_Rx_Patient",
            "doctor_name": "Dr. Test",
            "clinic_name": "Test Clinic",
            "diagnosis": "TEST_dx",
            "meds": [
                {"name": "Paracetamol", "dose": "500mg", "frequency": "TID",
                 "duration": "3d", "note": "After food"},
            ],
            "instructions": "Rest well.",
            "follow_up": "Review in 5 days",
        }
        r = api_client.post(f"{API}/prescriptions", json=payload)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["id"].startswith("rx_")
        yield d["id"]
        # teardown
        api_client.delete(f"{API}/prescriptions/{d['id']}")

    def test_create_and_shape(self, api_client, created_rid):
        r = api_client.get(f"{API}/prescriptions/{created_rid}")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["id"] == created_rid
        assert d["patient_name"] == "TEST_Rx_Patient"
        assert d["patient_key"] == "test-rx-patient"
        assert d["doctor_name"] == "Dr. Test"
        assert d["clinic_name"] == "Test Clinic"
        assert d["diagnosis"] == "TEST_dx"
        assert len(d["meds"]) == 1
        assert d["meds"][0]["name"] == "Paracetamol"
        assert d["created_at"] and d["updated_at"]
        assert "_id" not in d

    def test_list_and_filter(self, api_client, created_rid):
        # Listing all
        r = api_client.get(f"{API}/prescriptions")
        assert r.status_code == 200
        assert any(x["id"] == created_rid for x in r.json())

        # Filter by patient_key
        r2 = api_client.get(f"{API}/prescriptions", params={"patient_key": "test-rx-patient"})
        assert r2.status_code == 200
        assert all(x["patient_key"] == "test-rx-patient" for x in r2.json())
        assert any(x["id"] == created_rid for x in r2.json())

        # Filter by session_id (this one has none) → empty match
        r3 = api_client.get(f"{API}/prescriptions", params={"session_id": "no-such-sid"})
        assert r3.status_code == 200
        assert r3.json() == []

    def test_patch_updates_and_recomputes_patient_key(self, api_client, created_rid):
        r = api_client.patch(f"{API}/prescriptions/{created_rid}",
                             json={"patient_name": "TEST_Rx_Renamed", "diagnosis": "TEST_dx2"})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["patient_name"] == "TEST_Rx_Renamed"
        assert d["patient_key"] == "test-rx-renamed"
        assert d["diagnosis"] == "TEST_dx2"

    def test_patch_meds_fully_replace(self, api_client, created_rid):
        # Replace meds array entirely
        r = api_client.patch(f"{API}/prescriptions/{created_rid}",
                             json={"meds": [
                                 {"name": "Ibuprofen", "dose": "400mg"},
                                 {"name": "Vitamin C"},
                             ]})
        assert r.status_code == 200
        d = r.json()
        assert len(d["meds"]) == 2
        names = {m["name"] for m in d["meds"]}
        assert names == {"Ibuprofen", "Vitamin C"}

    def test_get_404(self, api_client):
        r = api_client.get(f"{API}/prescriptions/rx_doesnotexist")
        assert r.status_code == 404

    def test_patch_404(self, api_client):
        r = api_client.patch(f"{API}/prescriptions/rx_doesnotexist", json={"diagnosis": "x"})
        assert r.status_code == 404

    def test_delete_404(self, api_client):
        r = api_client.delete(f"{API}/prescriptions/rx_doesnotexist")
        assert r.status_code == 404

    def test_pdf(self, api_client, created_rid):
        r = api_client.get(f"{API}/prescriptions/{created_rid}/pdf", timeout=60)
        assert r.status_code == 200
        assert r.headers.get("content-type", "").startswith("application/pdf")
        assert r.content[:5] == b"%PDF-"
        assert len(r.content) > 1024

    def test_pdf_404(self, api_client):
        r = api_client.get(f"{API}/prescriptions/rx_nope/pdf")
        assert r.status_code == 404

    def test_create_requires_at_least_one_med(self, api_client):
        # Iteration 6: PrescriptionUpsert.meds now has Field(min_length=1)
        # Direct POST /api/prescriptions with empty meds MUST return 422.
        r = api_client.post(f"{API}/prescriptions", json={"patient_name": "TEST_x", "meds": []})
        assert r.status_code == 422, r.text

    def test_create_missing_meds_field_422(self, api_client):
        # Missing meds entirely also 422 (required field, no default now).
        r = api_client.post(f"{API}/prescriptions", json={"patient_name": "TEST_x"})
        assert r.status_code == 422, r.text

    def test_delete_flow(self, api_client):
        # Create a throwaway one to delete
        r = api_client.post(f"{API}/prescriptions", json={
            "patient_name": "TEST_Rx_Delete",
            "meds": [{"name": "Aspirin"}],
        })
        assert r.status_code == 200
        rid = r.json()["id"]
        # Delete
        rd = api_client.delete(f"{API}/prescriptions/{rid}")
        assert rd.status_code == 200
        assert rd.json() == {"deleted": rid}
        # GET should now 404
        rg = api_client.get(f"{API}/prescriptions/{rid}")
        assert rg.status_code == 404


class TestDraftPrescriptionFromSession:
    """POST /api/sessions/{sid}/prescription — auto-draft from clinical.prescribed_meds."""

    def test_draft_from_session_with_meds(self, api_client):
        # Create session + seed clinical with prescribed_meds
        s = api_client.post(f"{API}/sessions",
                            json={"title": "TEST_draft_from_session",
                                  "patient_name": "TEST_Draft_Patient"}).json()
        sid = s["id"]
        mongo, db = _mongo()
        try:
            db.sessions.update_one({"id": sid}, {"$set": {"clinical": {
                "diagnosis": "TEST_draft_dx",
                "prescribed_meds": [
                    {"name": "Paracetamol", "dose": "500mg", "note": "TID"},
                    {"name": "ORS", "dose": "1 pack"},
                ],
            }}})
        finally:
            mongo.close()

        r = api_client.post(f"{API}/sessions/{sid}/prescription")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["id"].startswith("rx_")
        assert d["session_id"] == sid
        assert d["patient_name"] == "TEST_Draft_Patient"
        assert d["patient_key"] == "test-draft-patient"
        assert d["diagnosis"] == "TEST_draft_dx"
        assert len(d["meds"]) == 2
        names = {m["name"] for m in d["meds"]}
        assert names == {"Paracetamol", "ORS"}
        # Filter by session_id shows it
        lst = api_client.get(f"{API}/prescriptions", params={"session_id": sid}).json()
        assert any(x["id"] == d["id"] for x in lst)
        # cleanup
        api_client.delete(f"{API}/prescriptions/{d['id']}")

    def test_draft_from_session_no_meds_allows_empty(self, api_client):
        """Draft endpoint accepts empty meds (asymmetric with direct POST)."""
        s = api_client.post(f"{API}/sessions",
                            json={"title": "TEST_draft_empty",
                                  "patient_name": "TEST_Empty_Patient"}).json()
        sid = s["id"]
        r = api_client.post(f"{API}/sessions/{sid}/prescription")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["id"].startswith("rx_")
        assert d["meds"] == []
        # cleanup
        api_client.delete(f"{API}/prescriptions/{d['id']}")

    def test_draft_from_missing_session_404(self, api_client):
        r = api_client.post(f"{API}/sessions/no-such-xyz/prescription")
        assert r.status_code == 404


# =========================================================================
# Iteration 6: Doctor identity scoping via X-Doctor-Id/X-Doctor-Name headers
# =========================================================================
# Skipped under iteration_8's AUTH_REQUIRED=true default: the api_client
# fixture now attaches Authorization: Bearer, and server-side "auth wins
# over header" means X-Doctor-Id header is a no-op in an authed request.
# Header-scoping semantics are still covered by
# TestAuth.test_create_session_auth_wins_over_header and by
# TestPatientsFirstClass.test_same_patient_different_doctor_different_patient_id.
@pytest.mark.skipif(
    os.environ.get("AUTH_REQUIRED", "false").lower() in ("1", "true", "yes"),
    reason="Legacy header-scoping semantics superseded by auth-wins in iter_8; enable by unsetting AUTH_REQUIRED.",
)
class TestDoctorIdentityHeaders:
    """Header-based per-doctor scoping. When X-Doctor-Id is present, session/
    patient/prescription endpoints scope to that doctor; without header they
    remain unscoped (preserves prior behaviour).
    """

    DOC_A = "doc_ramesh"
    DOC_A_NAME = "Dr. Ramesh Iyer"
    DOC_B = "doc_priya"
    DOC_B_NAME = "Dr. Priya Nair"

    def _mk_session(self, api_client, doctor_id, doctor_name, patient_name, title="TEST_iter6"):
        headers = {}
        if doctor_id:
            headers["X-Doctor-Id"] = doctor_id
        if doctor_name:
            headers["X-Doctor-Name"] = doctor_name
        r = api_client.post(f"{API}/sessions",
                            json={"title": title, "patient_name": patient_name},
                            headers=headers)
        assert r.status_code == 200, r.text
        return r.json()

    def test_session_persists_doctor_from_header(self, api_client):
        s = self._mk_session(api_client, self.DOC_A, self.DOC_A_NAME,
                             "TEST_iter6_HdrA")
        assert s["doctor_id"] == self.DOC_A
        assert s["doctor_name"] == self.DOC_A_NAME

    def test_session_header_wins_over_body(self, api_client):
        # Body sets doctor_id=X, but header sets doctor_id=DOC_A → header wins.
        r = api_client.post(
            f"{API}/sessions",
            json={"title": "TEST_iter6_hdrwin", "patient_name": "TEST_iter6_HdrWin",
                  "doctor_id": "doc_body_only", "doctor_name": "Body Name"},
            headers={"X-Doctor-Id": self.DOC_A, "X-Doctor-Name": self.DOC_A_NAME},
        )
        assert r.status_code == 200
        d = r.json()
        assert d["doctor_id"] == self.DOC_A
        assert d["doctor_name"] == self.DOC_A_NAME

    def test_session_body_used_when_no_header(self, api_client):
        r = api_client.post(
            f"{API}/sessions",
            json={"title": "TEST_iter6_bodyonly", "patient_name": "TEST_iter6_BodyOnly",
                  "doctor_id": "doc_bodyonly", "doctor_name": "Body Only"},
        )
        assert r.status_code == 200
        d = r.json()
        assert d["doctor_id"] == "doc_bodyonly"
        assert d["doctor_name"] == "Body Only"

    def test_list_sessions_filters_by_doctor_header(self, api_client):
        # Seed 2 sessions under different doctors
        sA = self._mk_session(api_client, self.DOC_A, self.DOC_A_NAME, "TEST_iter6_ListA")
        sB = self._mk_session(api_client, self.DOC_B, self.DOC_B_NAME, "TEST_iter6_ListB")
        # With DOC_A header
        rA = api_client.get(f"{API}/sessions", headers={"X-Doctor-Id": self.DOC_A})
        assert rA.status_code == 200
        idsA = {s["id"] for s in rA.json()}
        assert sA["id"] in idsA
        assert sB["id"] not in idsA
        # With DOC_B header
        rB = api_client.get(f"{API}/sessions", headers={"X-Doctor-Id": self.DOC_B})
        idsB = {s["id"] for s in rB.json()}
        assert sB["id"] in idsB
        assert sA["id"] not in idsB
        # No header — both visible (regression)
        rAll = api_client.get(f"{API}/sessions")
        ids_all = {s["id"] for s in rAll.json()}
        assert sA["id"] in ids_all and sB["id"] in ids_all

    def test_list_patients_filters_by_doctor_header(self, api_client):
        # Create sessions for patient A under DOC_A, patient B under DOC_B
        pA_name = "TEST_iter6_PatA_" + uuid.uuid4().hex[:6]
        pB_name = "TEST_iter6_PatB_" + uuid.uuid4().hex[:6]
        sA = self._mk_session(api_client, self.DOC_A, self.DOC_A_NAME, pA_name)
        sB = self._mk_session(api_client, self.DOC_B, self.DOC_B_NAME, pB_name)
        pkA = sA["patient_key"]
        pkB = sB["patient_key"]

        # DOC_A scope → only Patient A row
        rA = api_client.get(f"{API}/patients", headers={"X-Doctor-Id": self.DOC_A})
        assert rA.status_code == 200
        keysA = {p["patient_key"] for p in rA.json()}
        assert pkA in keysA
        assert pkB not in keysA

        # DOC_B scope → only Patient B row
        rB = api_client.get(f"{API}/patients", headers={"X-Doctor-Id": self.DOC_B})
        keysB = {p["patient_key"] for p in rB.json()}
        assert pkB in keysB
        assert pkA not in keysB

        # No header — both patients visible
        rAll = api_client.get(f"{API}/patients")
        keys_all = {p["patient_key"] for p in rAll.json()}
        assert pkA in keys_all and pkB in keys_all

    def test_prescription_scoping_and_header_persistence(self, api_client):
        # Create Rx under DOC_A with header
        rxA_payload = {
            "patient_name": "TEST_iter6_RxA",
            "diagnosis": "TEST_hdr_dx",
            "meds": [{"name": "Paracetamol", "dose": "500mg"}],
        }
        rA = api_client.post(f"{API}/prescriptions", json=rxA_payload,
                             headers={"X-Doctor-Id": self.DOC_A, "X-Doctor-Name": self.DOC_A_NAME})
        assert rA.status_code == 200, rA.text
        rxA = rA.json()
        assert rxA["doctor_id"] == self.DOC_A
        # doctor_name may fall back to header when not in body
        assert rxA["doctor_name"] == self.DOC_A_NAME

        # Create Rx under DOC_B with header
        rxB_payload = {
            "patient_name": "TEST_iter6_RxB",
            "diagnosis": "TEST_hdr_dx_B",
            "meds": [{"name": "Aspirin"}],
        }
        rB = api_client.post(f"{API}/prescriptions", json=rxB_payload,
                             headers={"X-Doctor-Id": self.DOC_B, "X-Doctor-Name": self.DOC_B_NAME})
        assert rB.status_code == 200
        rxB = rB.json()
        assert rxB["doctor_id"] == self.DOC_B

        try:
            # List with DOC_A → only rxA
            lA = api_client.get(f"{API}/prescriptions", headers={"X-Doctor-Id": self.DOC_A})
            ids_A = {r["id"] for r in lA.json()}
            assert rxA["id"] in ids_A
            assert rxB["id"] not in ids_A

            # List with DOC_B → only rxB
            lB = api_client.get(f"{API}/prescriptions", headers={"X-Doctor-Id": self.DOC_B})
            ids_B = {r["id"] for r in lB.json()}
            assert rxB["id"] in ids_B
            assert rxA["id"] not in ids_B

            # No header → both
            lAll = api_client.get(f"{API}/prescriptions")
            ids_all = {r["id"] for r in lAll.json()}
            assert rxA["id"] in ids_all and rxB["id"] in ids_all

            # Combined patient_key + doctor filter
            pk = rxA["patient_key"]
            lcombo = api_client.get(f"{API}/prescriptions",
                                    params={"patient_key": pk},
                                    headers={"X-Doctor-Id": self.DOC_A})
            assert lcombo.status_code == 200
            combo_items = lcombo.json()
            assert all(x["patient_key"] == pk and x["doctor_id"] == self.DOC_A
                       for x in combo_items)
            # DOC_B + patient_key of A → empty
            lempty = api_client.get(f"{API}/prescriptions",
                                    params={"patient_key": pk},
                                    headers={"X-Doctor-Id": self.DOC_B})
            assert lempty.status_code == 200
            assert all(x["doctor_id"] == self.DOC_B for x in lempty.json())
            assert rxA["id"] not in {x["id"] for x in lempty.json()}
        finally:
            api_client.delete(f"{API}/prescriptions/{rxA['id']}")
            api_client.delete(f"{API}/prescriptions/{rxB['id']}")

    def test_draft_from_session_inherits_doctor_id_from_session(self, api_client):
        # Session created under DOC_A (header)
        s = self._mk_session(api_client, self.DOC_A, self.DOC_A_NAME,
                             "TEST_iter6_DraftInherit")
        # Draft WITHOUT a header — should inherit doctor_id from session
        r = api_client.post(f"{API}/sessions/{s['id']}/prescription")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["doctor_id"] == self.DOC_A
        # doctor_name falls back to session's doctor_name
        assert d["doctor_name"] == self.DOC_A_NAME
        api_client.delete(f"{API}/prescriptions/{d['id']}")

    def test_draft_from_session_header_overrides_session_doctor(self, api_client):
        # Session under DOC_A, draft with DOC_B header → header wins
        s = self._mk_session(api_client, self.DOC_A, self.DOC_A_NAME,
                             "TEST_iter6_DraftOverride")
        r = api_client.post(f"{API}/sessions/{s['id']}/prescription",
                            headers={"X-Doctor-Id": self.DOC_B,
                                     "X-Doctor-Name": self.DOC_B_NAME})
        assert r.status_code == 200
        d = r.json()
        assert d["doctor_id"] == self.DOC_B
        assert d["doctor_name"] == self.DOC_B_NAME
        api_client.delete(f"{API}/prescriptions/{d['id']}")

    def test_draft_from_session_still_allows_empty_meds(self, api_client):
        # Regression: asymmetric behaviour — draft endpoint still accepts empty
        # meds even after direct POST enforces min_length=1
        s = self._mk_session(api_client, None, None, "TEST_iter6_DraftEmpty")
        r = api_client.post(f"{API}/sessions/{s['id']}/prescription")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["meds"] == []
        api_client.delete(f"{API}/prescriptions/{d['id']}")

    def test_voice_profiles_scope_by_doctor_on_session_create(self, api_client):
        """When session is created with use_saved_profiles=true AND a doctor
        header, only voice profiles matching that doctor_id are seeded.
        """
        # Seed 2 voice_profiles directly in mongo — one per doctor
        mongo, db = _mongo()
        pid_A = f"vp_{uuid.uuid4().hex[:12]}"
        pid_B = f"vp_{uuid.uuid4().hex[:12]}"
        try:
            db.voice_profiles.insert_many([
                {"id": pid_A, "label": "Ramesh voice", "embedding_centroid": [0.1] * 192,
                 "sample_count": 1, "created_at": now_iso_str(), "last_used_at": now_iso_str(),
                 "doctor_id": self.DOC_A, "usage_count": 1},
                {"id": pid_B, "label": "Priya voice", "embedding_centroid": [0.2] * 192,
                 "sample_count": 1, "created_at": now_iso_str(), "last_used_at": now_iso_str(),
                 "doctor_id": self.DOC_B, "usage_count": 1},
            ])
            # Create session under DOC_A with use_saved_profiles=True
            r = api_client.post(
                f"{API}/sessions",
                json={"title": "TEST_iter6_vp_scope", "patient_name": "TEST_iter6_VP",
                      "use_saved_profiles": True},
                headers={"X-Doctor-Id": self.DOC_A, "X-Doctor-Name": self.DOC_A_NAME},
            )
            assert r.status_code == 200, r.text
            d = r.json()
            labels = [sp.get("label") for sp in d.get("speakers", [])]
            profile_ids = [sp.get("profile_id") for sp in d.get("speakers", [])]
            # Only DOC_A's profile should be seeded, not DOC_B's
            assert pid_A in profile_ids
            assert pid_B not in profile_ids
        finally:
            db.voice_profiles.delete_many({"id": {"$in": [pid_A, pid_B]}})
            mongo.close()


def now_iso_str():
    from datetime import datetime, timezone as tz
    return datetime.now(tz.utc).isoformat()



# =========================================================================
# Iteration 7: Emergent Google Auth (login / me / logout + write-gating)
# =========================================================================
from datetime import datetime, timedelta, timezone


def _seed_user_session(email_prefix: str = "test.user", ttl_days: int = 7):
    """Insert a users row + user_sessions row directly (mimics the mongosh
    playbook). Returns (user_id, email, name, session_token).
    Uses datetime (not str) for expires_at so we exercise the primary code path.
    """
    mongo, db = _mongo()
    now = datetime.now(timezone.utc)
    stamp = int(now.timestamp() * 1000)
    user_id = f"user_test_{stamp}_{uuid.uuid4().hex[:6]}"
    email = f"{email_prefix}.{stamp}@example.com"
    name = "Test Doctor"
    token = f"test_token_{stamp}_{uuid.uuid4().hex[:8]}"
    try:
        db.users.insert_one({
            "user_id": user_id,
            "email": email,
            "name": name,
            "picture": "https://via.placeholder.com/150",
            "created_at": now.isoformat(),
        })
        db.user_sessions.insert_one({
            "user_id": user_id,
            "session_token": token,
            "expires_at": now + timedelta(days=ttl_days),
            "created_at": now,
        })
    finally:
        mongo.close()
    return user_id, email, name, token


def _seed_user_session_expired():
    """Same as above but expires_at set to the PAST."""
    mongo, db = _mongo()
    now = datetime.now(timezone.utc)
    stamp = int(now.timestamp() * 1000)
    user_id = f"user_test_exp_{stamp}"
    email = f"test.user.exp.{stamp}@example.com"
    token = f"test_token_exp_{stamp}"
    try:
        db.users.insert_one({
            "user_id": user_id, "email": email, "name": "Expired Doc",
            "picture": None, "created_at": now.isoformat(),
        })
        db.user_sessions.insert_one({
            "user_id": user_id, "session_token": token,
            "expires_at": now - timedelta(hours=1),
            "created_at": now - timedelta(days=8),
        })
    finally:
        mongo.close()
    return token


def _seed_user_session_expired_str():
    """expires_at stored as ISO string in the past (Mongo round-trip variant)."""
    mongo, db = _mongo()
    now = datetime.now(timezone.utc)
    stamp = int(now.timestamp() * 1000)
    user_id = f"user_test_expstr_{stamp}"
    email = f"test.user.expstr.{stamp}@example.com"
    token = f"test_token_expstr_{stamp}"
    try:
        db.users.insert_one({
            "user_id": user_id, "email": email, "name": "Expired Str Doc",
            "picture": None, "created_at": now.isoformat(),
        })
        db.user_sessions.insert_one({
            "user_id": user_id, "session_token": token,
            "expires_at": (now - timedelta(hours=1)).isoformat(),
            "created_at": now.isoformat(),
        })
    finally:
        mongo.close()
    return token


def _cleanup_test_auth():
    mongo, db = _mongo()
    try:
        # Do NOT touch the module-scoped api_client bearer token
        # (test_token_apiclient_*) — only clean iter_7 TestAuth-seeded rows.
        db.users.delete_many({"email": {"$regex": r"^test\.user\."}})
        db.user_sessions.delete_many({"session_token": {"$regex": r"^test_token_(?!apiclient_)"}})
    finally:
        mongo.close()


class TestAuth:
    """/api/auth/login, /me, /logout + write-gating + auth-wins-over-header."""

    @classmethod
    def teardown_class(cls):
        _cleanup_test_auth()

    # --- /auth/login validation & external rejection --------------------
    def test_login_empty_session_id_422(self, api_client):
        r = api_client.post(f"{API}/auth/login", json={"session_id": ""})
        assert r.status_code == 422, r.text

    def test_login_missing_field_422(self, api_client):
        r = api_client.post(f"{API}/auth/login", json={})
        assert r.status_code == 422, r.text

    @pytest.mark.slow
    def test_login_bogus_session_id_401(self, api_client):
        """Hits the REAL Emergent auth endpoint — opt-in via -m slow."""
        r = api_client.post(f"{API}/auth/login", json={"session_id": "bogus-token"})
        # Expect 401 (or 502 if provider is unreachable/rate-limited).
        assert r.status_code in (401, 502), r.text
        if r.status_code == 401:
            body = r.json()
            assert "invalid session_id" in (body.get("detail") or "").lower()

    # --- /auth/me via bearer ------------------------------------------
    def test_me_no_auth_401(self, api_client):
        # Use a fresh Session to avoid picking up any prior cookies
        s = requests.Session()
        r = s.get(f"{API}/auth/me")
        assert r.status_code == 401

    def test_me_with_bearer_ok(self, api_client):
        _, email, name, token = _seed_user_session()
        s = requests.Session()
        r = s.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["email"] == email
        assert d["name"] == name
        assert d["user_id"].startswith("user_test_")
        assert d.get("picture") == "https://via.placeholder.com/150"

    def test_me_with_cookie_ok(self, api_client):
        _, email, _, token = _seed_user_session()
        s = requests.Session()
        s.cookies.set("session_token", token)
        r = s.get(f"{API}/auth/me")
        assert r.status_code == 200, r.text
        assert r.json()["email"] == email

    def test_me_invalid_bearer_401(self, api_client):
        s = requests.Session()
        r = s.get(f"{API}/auth/me",
                  headers={"Authorization": "Bearer does_not_exist_token_xyz"})
        assert r.status_code == 401

    def test_me_expired_datetime_401(self, api_client):
        token = _seed_user_session_expired()
        s = requests.Session()
        r = s.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 401

    def test_me_expired_str_401(self, api_client):
        """String-typed expires_at in the past also returns 401."""
        token = _seed_user_session_expired_str()
        s = requests.Session()
        r = s.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 401

    # --- /auth/logout ---------------------------------------------------
    def test_logout_deletes_session_row(self, api_client):
        _, _, _, token = _seed_user_session()
        s = requests.Session()
        # sanity: /me works pre-logout
        r0 = s.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert r0.status_code == 200

        r1 = s.post(f"{API}/auth/logout", headers={"Authorization": f"Bearer {token}"})
        assert r1.status_code == 200, r1.text
        assert r1.json() == {"ok": True}

        # Verify the DB row is gone
        mongo, db = _mongo()
        try:
            row = db.user_sessions.find_one({"session_token": token})
        finally:
            mongo.close()
        assert row is None, "user_sessions row should be deleted after logout"

        # Subsequent /me with same bearer → 401
        r2 = s.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert r2.status_code == 401

    def test_logout_no_token_still_ok(self, api_client):
        # logout without a token is a no-op that still returns 200 (idempotent)
        s = requests.Session()
        r = s.post(f"{API}/auth/logout")
        assert r.status_code == 200
        assert r.json() == {"ok": True}

    # --- POST /api/sessions with auth: auth wins over header ----------
    def test_create_session_authenticated_uses_user_identity(self, api_client):
        user_id, _, name, token = _seed_user_session()
        s = requests.Session()
        r = s.post(f"{API}/sessions",
                   json={"title": "TEST_iter7_auth", "patient_name": "TEST_iter7_pat"},
                   headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["doctor_id"] == user_id
        assert d["doctor_name"] == name

    def test_create_session_auth_wins_over_header(self, api_client):
        """Even if X-Doctor-Id contradicts, the authenticated user wins."""
        user_id, _, name, token = _seed_user_session()
        s = requests.Session()
        r = s.post(
            f"{API}/sessions",
            json={"title": "TEST_iter7_authwin", "patient_name": "TEST_iter7_authwin_pat",
                  "doctor_id": "doc_body_evil", "doctor_name": "Body Evil"},
            headers={
                "Authorization": f"Bearer {token}",
                "X-Doctor-Id": "doc_hdr_evil",
                "X-Doctor-Name": "Header Evil",
            },
        )
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["doctor_id"] == user_id, "auth user_id should win"
        assert d["doctor_name"] == name, "auth name should win"

    # --- AUTH_REQUIRED gate (writes) -----------------------------------
    @pytest.mark.skipif(
        os.environ.get("AUTH_REQUIRED", "false").lower() in ("1", "true", "yes"),
        reason="AUTH_REQUIRED is now the default 'true' in iter_8; this test only makes sense when it's flipped back to 'false'.",
    )
    def test_write_allowed_when_auth_required_false(self, api_client, monkeypatch):
        """Default AUTH_REQUIRED=false → POST /sessions without any auth returns 200."""
        s = requests.Session()
        r = s.post(f"{API}/sessions",
                   json={"title": "TEST_iter7_default_open", "patient_name": "TEST_iter7_open"})
        assert r.status_code == 200, r.text

    @pytest.mark.slow
    def test_write_blocked_when_auth_required_true(self, api_client):
        """Toggle AUTH_REQUIRED=true on the running backend, verify POST /sessions
        without auth → 401, GET endpoints still 200 (public reads). Restore after.
        """
        # We need to mutate the backend process env at runtime. The backend reads
        # os.environ.get('AUTH_REQUIRED', 'false') on every request, so we set the
        # env in /app/backend/.env, restart backend, run assertions, then restore.
        import time
        env_path = pathlib.Path("/app/backend/.env")
        original = env_path.read_text()
        try:
            if "AUTH_REQUIRED" not in original:
                env_path.write_text(original.rstrip() + "\nAUTH_REQUIRED=true\n")
            else:
                new = "\n".join(
                    (line if not line.startswith("AUTH_REQUIRED=") else "AUTH_REQUIRED=true")
                    for line in original.splitlines()
                )
                env_path.write_text(new + "\n")
            subprocess.run(["sudo", "supervisorctl", "restart", "backend"],
                           check=False, capture_output=True)
            # Poll for readiness
            for _ in range(30):
                try:
                    hr = requests.get(f"{API}/health", timeout=2)
                    if hr.status_code == 200:
                        break
                except Exception:
                    pass
                time.sleep(1)

            s = requests.Session()
            # Write without auth → 401
            r = s.post(f"{API}/sessions",
                       json={"title": "TEST_iter7_gated", "patient_name": "TEST_iter7_gated"})
            assert r.status_code == 401, f"expected 401 with AUTH_REQUIRED=true, got {r.status_code}: {r.text}"

            # Read stays public
            r2 = s.get(f"{API}/sessions")
            assert r2.status_code == 200

            # Write WITH valid auth → 200
            user_id, _, _, token = _seed_user_session()
            r3 = s.post(f"{API}/sessions",
                        json={"title": "TEST_iter7_gated_ok",
                              "patient_name": "TEST_iter7_gated_ok"},
                        headers={"Authorization": f"Bearer {token}"})
            assert r3.status_code == 200, r3.text
            assert r3.json()["doctor_id"] == user_id
        finally:
            env_path.write_text(original)
            subprocess.run(["sudo", "supervisorctl", "restart", "backend"],
                           check=False, capture_output=True)
            for _ in range(30):
                try:
                    hr = requests.get(f"{API}/health", timeout=2)
                    if hr.status_code == 200:
                        break
                except Exception:
                    pass
                time.sleep(1)



# =========================================================================
# Iteration 8: AUTH_REQUIRED gate + Patient first-class + Rate limit
# =========================================================================
class TestAuthRequiredGate:
    """AUTH_REQUIRED=true is set in /app/backend/.env. Writes without auth
    must return 401; reads stay public."""

    def test_post_sessions_no_auth_401(self):
        s = requests.Session()  # no bearer, no cookie
        r = s.post(f"{API}/sessions",
                   json={"title": "TEST_iter8_noauth", "patient_name": "TEST_iter8_noauth"})
        assert r.status_code == 401, r.text

    def test_get_sessions_public(self):
        s = requests.Session()
        r = s.get(f"{API}/sessions")
        assert r.status_code == 200

    def test_get_health_public(self):
        s = requests.Session()
        r = s.get(f"{API}/health")
        assert r.status_code == 200

    def test_get_prescriptions_public(self):
        s = requests.Session()
        r = s.get(f"{API}/prescriptions")
        assert r.status_code == 200

    def test_post_sessions_with_bearer_ok(self, api_client):
        # api_client already has bearer token attached
        r = api_client.post(f"{API}/sessions",
                            json={"title": "TEST_iter8_ok", "patient_name": "TEST_iter8_ok"})
        assert r.status_code == 200

    def test_post_sessions_with_cookie_ok(self):
        _, _, _, token = _seed_user_session(email_prefix="test.user.iter8cookie")
        s = requests.Session()
        s.cookies.set("session_token", token)
        r = s.post(f"{API}/sessions",
                   json={"title": "TEST_iter8_cookie", "patient_name": "TEST_iter8_cookie"})
        assert r.status_code == 200, r.text


class TestPatientsFirstClass:
    """First-class `patients` collection with stable pt_ ids."""

    def test_session_response_has_patient_id_and_key(self, api_client):
        # Use a unique name to avoid collisions
        name = f"Rohit Verma Iter8 {uuid.uuid4().hex[:6]}"
        r = api_client.post(f"{API}/sessions",
                            json={"title": "TEST_iter8_pid", "patient_name": name})
        assert r.status_code == 200, r.text
        d = r.json()
        assert "patient_id" in d
        assert d["patient_id"], f"patient_id should be set, got {d.get('patient_id')}"
        assert d["patient_id"].startswith("pt_"), d["patient_id"]
        # Legacy slug still present
        assert d["patient_key"] == name.lower().replace(" ", "-").replace("--", "-")

    def test_same_patient_same_doctor_reuses_patient_id(self, api_client):
        """Two sessions with SAME patient_name from SAME doctor → SAME patient_id."""
        name = f"Rohit Verma Idem {uuid.uuid4().hex[:6]}"
        r1 = api_client.post(f"{API}/sessions",
                             json={"title": "TEST_iter8_v1", "patient_name": name}).json()
        r2 = api_client.post(f"{API}/sessions",
                             json={"title": "TEST_iter8_v2", "patient_name": name}).json()
        assert r1["patient_id"] and r2["patient_id"]
        assert r1["patient_id"] == r2["patient_id"], (r1["patient_id"], r2["patient_id"])

    def test_same_patient_different_doctor_different_patient_id(self):
        """SAME patient_name but DIFFERENT doctors → DIFFERENT patient_ids
        (per-doctor scoping). Use two fresh auth tokens seeded via helper."""
        name = f"Same Patient Diff Doc {uuid.uuid4().hex[:6]}"
        _, _, _, tok_A = _seed_user_session(email_prefix="test.user.docA")
        _, _, _, tok_B = _seed_user_session(email_prefix="test.user.docB")

        sA = requests.Session()
        sA.headers.update({"Authorization": f"Bearer {tok_A}"})
        rA = sA.post(f"{API}/sessions",
                     json={"title": "TEST_iter8_scopeA", "patient_name": name})
        assert rA.status_code == 200, rA.text

        sB = requests.Session()
        sB.headers.update({"Authorization": f"Bearer {tok_B}"})
        rB = sB.post(f"{API}/sessions",
                     json={"title": "TEST_iter8_scopeB", "patient_name": name})
        assert rB.status_code == 200, rB.text

        pidA = rA.json()["patient_id"]
        pidB = rB.json()["patient_id"]
        assert pidA and pidB
        assert pidA != pidB, f"different doctors should get different patient_ids: {pidA} vs {pidB}"

    def test_get_patient_by_pt_id(self, api_client):
        """GET /api/patients/{pt_...} returns timeline with patient_id."""
        name = f"Timeline Pat {uuid.uuid4().hex[:6]}"
        s = api_client.post(f"{API}/sessions",
                            json={"title": "TEST_iter8_tl", "patient_name": name}).json()
        pid = s["patient_id"]
        assert pid.startswith("pt_")
        r = api_client.get(f"{API}/patients/{pid}")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["patient_id"] == pid
        assert d["patient_key"] == s["patient_key"]
        assert d["visit_count"] >= 1
        # Sessions in timeline stamped with patient_id
        assert any(sess.get("patient_id") == pid for sess in d["sessions"])

    def test_get_patient_by_slug_backward_compat(self, api_client):
        """GET /api/patients/{legacy-slug} still works and returns same doc."""
        name = f"Slug BC {uuid.uuid4().hex[:6]}"
        s = api_client.post(f"{API}/sessions",
                            json={"title": "TEST_iter8_slug", "patient_name": name}).json()
        pk = s["patient_key"]
        pid = s["patient_id"]
        r_slug = api_client.get(f"{API}/patients/{pk}")
        r_pid = api_client.get(f"{API}/patients/{pid}")
        assert r_slug.status_code == 200
        assert r_pid.status_code == 200
        assert r_slug.json()["patient_id"] == pid
        # Same visit_count for both entry points
        assert r_slug.json()["visit_count"] == r_pid.json()["visit_count"]

    def test_prescription_has_patient_id(self, api_client):
        """POST /api/prescriptions with patient_name → response has patient_id."""
        name = f"Rx Pat {uuid.uuid4().hex[:6]}"
        r = api_client.post(f"{API}/prescriptions", json={
            "patient_name": name,
            "diagnosis": "TEST_dx",
            "meds": [{"name": "Paracetamol", "dose": "500mg"}],
        })
        assert r.status_code == 200, r.text
        d = r.json()
        assert d.get("patient_id"), f"patient_id should be set on prescription: {d}"
        assert d["patient_id"].startswith("pt_")
        # cleanup
        api_client.delete(f"{API}/prescriptions/{d['id']}")

    def test_draft_from_session_inherits_patient_id(self, api_client):
        """Draft prescription from a session inherits patient_id."""
        name = f"Draft Pat {uuid.uuid4().hex[:6]}"
        s = api_client.post(f"{API}/sessions",
                            json={"title": "TEST_iter8_draftpid", "patient_name": name}).json()
        r = api_client.post(f"{API}/sessions/{s['id']}/prescription")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d.get("patient_id") == s["patient_id"], (d.get("patient_id"), s["patient_id"])
        api_client.delete(f"{API}/prescriptions/{d['id']}")


class TestMigratePatientsEndpoint:
    """POST /api/admin/migrate-patients — auth required, idempotent."""

    def test_migrate_no_auth_401(self):
        s = requests.Session()
        r = s.post(f"{API}/admin/migrate-patients")
        assert r.status_code == 401, r.text

    def test_migrate_authed_shape_and_idempotent(self, api_client):
        r1 = api_client.post(f"{API}/admin/migrate-patients")
        assert r1.status_code == 200, r1.text
        d1 = r1.json()
        for k in ("patients_created", "sessions_stamped",
                  "prescriptions_stamped", "voice_profiles_stamped"):
            assert k in d1, f"missing {k}: {d1}"
            assert isinstance(d1[k], int)
        # Second invocation should be a no-op (all zero) since we just backfilled
        r2 = api_client.post(f"{API}/admin/migrate-patients")
        assert r2.status_code == 200
        d2 = r2.json()
        assert d2["patients_created"] == 0, d2
        assert d2["sessions_stamped"] == 0, d2
        assert d2["prescriptions_stamped"] == 0, d2
        assert d2["voice_profiles_stamped"] == 0, d2


class TestRateLimit:
    """Sliding-window rate limit on /api/auth/login (8/60s per IP)."""

    def test_429_after_9_bogus_login_attempts_same_ip(self):
        # Use a unique X-Forwarded-For so this test's bucket is isolated
        ip = f"10.42.{uuid.uuid4().int % 250}.{uuid.uuid4().int % 250}"
        s = requests.Session()
        statuses = []
        for _ in range(12):
            r = s.post(f"{API}/auth/login",
                       json={"session_id": "bogus-token-xyz"},
                       headers={"X-Forwarded-For": ip})
            statuses.append(r.status_code)
        # First 8 should be non-429 (401 rejection from Emergent or 502 if provider unreachable)
        assert all(c in (401, 502) for c in statuses[:8]), statuses
        # 9th onwards should include at least one 429
        assert 429 in statuses[8:], f"expected 429 after 8 hits, got {statuses}"
        # A 429 response should have Retry-After header
        last_429_idx = next(i for i, c in enumerate(statuses) if c == 429)
        r_last = s.post(f"{API}/auth/login",
                        json={"session_id": "bogus-token-xyz"},
                        headers={"X-Forwarded-For": ip})
        if r_last.status_code == 429:
            assert "retry-after" in {k.lower() for k in r_last.headers.keys()}

    def test_rate_limit_isolated_per_xff_ip(self):
        """Different X-Forwarded-For values → independent buckets."""
        ipA = f"10.99.{uuid.uuid4().int % 250}.1"
        ipB = f"10.99.{uuid.uuid4().int % 250}.2"
        s = requests.Session()
        # Fill IP A's bucket
        for _ in range(9):
            s.post(f"{API}/auth/login",
                   json={"session_id": "bogus-a"},
                   headers={"X-Forwarded-For": ipA})
        # IP A should now be rate limited
        rA = s.post(f"{API}/auth/login",
                    json={"session_id": "bogus-a"},
                    headers={"X-Forwarded-For": ipA})
        assert rA.status_code == 429, (rA.status_code, rA.text)
        # IP B should still be allowed (first request)
        rB = s.post(f"{API}/auth/login",
                    json={"session_id": "bogus-b"},
                    headers={"X-Forwarded-For": ipB})
        assert rB.status_code in (401, 502), (rB.status_code, rB.text)
