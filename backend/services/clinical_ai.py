"""LLM-powered clinical entity extraction for CliniQ.

Uses Claude Sonnet 4.6 (via emergentintegrations, EMERGENT_LLM_KEY) to turn a
diarized transcript into a structured clinical summary: symptoms with
onset attributes, potential concerns, recommended follow-up questions,
missing vital-sign parameters, diagnosis, prescribed medications,
compliance score, risk level, and allergies. Also computes per-segment
AI symptom callouts (e.g. "Detected Fever" on a specific utterance) using
a simple keyword scan against the extracted symptoms — cheap + reliable.
"""
from __future__ import annotations

import json
import logging
import os
import re
from typing import List, Optional

log = logging.getLogger(__name__)


SYSTEM_PROMPT = """You are CliniQ Clinical Copilot, an AI assistant that turns a diarized doctor-patient consultation transcript into a structured clinical summary. The transcript may mix English, Hindi, Tamil, Telugu, Bengali, Marathi, or other languages — you handle all of them.

CRITICAL — SPEAKER ATTRIBUTION (safety-critical, this is what makes CliniQ different):
Every symptom, medication mention, and concern MUST be tagged with `attributed_to`, describing which participant surfaced it. The transcript labels each utterance with a role like "Doctor", "Patient", "Speaker 3 · Daughter", "Nurse Priya", etc.

Rules for `attributed_to`:
- If the patient themself said it → attributed_to.role = "patient", label = "Patient"
- If a family member said it → attributed_to.role = "family", label = the exact speaker label (e.g. "Daughter", "Son", "Spouse", "Speaker 3")
- If a nurse / other staff said it → attributed_to.role = "nurse" or "staff", label = the speaker label
- If the doctor observed / examined it themself (not just repeating back) → attributed_to.role = "doctor_observed", label = "Doctor (observed)"
- If a translator / interpreter said it → attributed_to.role = "translator", label = the speaker label
- If unclear → attributed_to.role = "unknown", label = "Unknown"

Return ONLY valid JSON matching this exact schema (no markdown, no prose, no code fences):

{
  "diagnosis": "string (short primary diagnosis, empty if unclear)",
  "symptoms": [
    { "name": "Headache", "onset": "since yesterday", "confirmed": true,
      "attributed_to": { "role": "patient", "label": "Patient", "quote": "kal se sar dard ho raha hai" } }
  ],
  "prescribed_meds": [
    { "name": "Paracetamol", "dose": "500mg", "note": "optional short note",
      "attributed_to": { "role": "doctor_observed", "label": "Doctor" } }
  ],
  "potential_concerns": [
    { "title": "Review Hydration Status", "detail": "one sentence explaining risk",
      "attributed_to": { "role": "family", "label": "Daughter", "quote": "raat ko woh do baar utthin" } }
  ],
  "recommended_questions": ["Any travel history in the past 14 days?"],
  "missing_parameters": ["Blood Pressure not recorded"],
  "compliance_score": 0-100,
  "risk_level": "Low" | "Medium" | "High",
  "allergies": [
    { "name": "Penicillin",
      "attributed_to": { "role": "patient", "label": "Patient" } }
  ],
  "summary_note": "1-2 sentence plain-English recap of the consultation"
}

Other rules:
- If a symptom's onset is not stated, set onset to "not specified".
- `quote` inside attributed_to is optional but STRONGLY encouraged — a short direct excerpt (≤80 chars) from the transcript in the ORIGINAL language.
- Missing parameters must be exactly one of: "Blood Pressure not recorded", "Heart Rate not recorded", "Body Temperature not recorded", "Weight not recorded", "Oxygen Saturation not recorded" — include only the ones that were NOT captured in the transcript.
- compliance_score reflects how complete the doctor's history-taking was.
- risk_level "High" only if symptoms suggest urgent concern (chest pain, breathlessness at rest, altered consciousness, high fever with rigors, etc.).
- allergies must be [] if none mentioned. Do NOT hallucinate.
- Output MUST be a single JSON object, nothing before or after.
"""


VALID_ATTR_ROLES = {"patient", "family", "nurse", "staff", "doctor_observed", "translator", "unknown"}


def _sanitize_attribution(attr) -> dict:
    """Coerce whatever the LLM returned into a safe {role, label, quote} shape."""
    if not isinstance(attr, dict):
        return {"role": "unknown", "label": "Unknown", "quote": None}
    role = str(attr.get("role") or "unknown").lower().strip()
    if role not in VALID_ATTR_ROLES:
        role = "unknown"
    label = str(attr.get("label") or "Unknown").strip()[:80] or "Unknown"
    quote = attr.get("quote")
    if quote:
        quote = str(quote).strip()[:200]
    return {"role": role, "label": label, "quote": quote or None}


def _apply_attribution_defaults(data: dict) -> dict:
    """Ensure every symptom/med/concern/allergy has an attributed_to shape."""
    for key in ("symptoms", "prescribed_meds", "potential_concerns", "allergies"):
        items = data.get(key) or []
        # Allergies used to be strings — coerce
        normalized = []
        for it in items:
            if isinstance(it, str):
                it = {"name": it, "attributed_to": None}
            if not isinstance(it, dict):
                continue
            it["attributed_to"] = _sanitize_attribution(it.get("attributed_to"))
            normalized.append(it)
        data[key] = normalized
    return data


def _flatten_transcript(segments: List[dict], session: dict) -> str:
    lines = []
    patient_name = session.get("patient_name") or "the patient"
    title = session.get("title") or "Consultation"
    lines.append(f"Title: {title} · Patient: {patient_name}")
    lines.append("---")
    labels = {sp["speaker_id"]: sp["label"] for sp in session.get("speakers", [])}
    for seg in segments:
        who = labels.get(seg.get("speaker_id")) or seg.get("speaker_label") or seg.get("speaker_id") or "Unknown"
        text = (seg.get("text") or "").strip()
        if not text:
            continue
        lang = seg.get("language")
        tag = f" [{lang}]" if lang else ""
        lines.append(f"{who}{tag}: {text}")
    return "\n".join(lines)


def _extract_json(raw: str) -> dict:
    """Robust JSON extraction: handles ```json fences, leading prose, trailing text."""
    if not raw:
        return {}
    # strip fenced blocks
    m = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", raw, re.DOTALL)
    if m:
        raw = m.group(1)
    # find first {...} balanced block
    start = raw.find("{")
    if start < 0:
        return {}
    depth = 0
    for i in range(start, len(raw)):
        ch = raw[i]
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                try:
                    return json.loads(raw[start:i + 1])
                except Exception as e:
                    log.warning("JSON parse failed: %s", e)
                    return {}
    return {}


async def extract_entities(session: dict, segments: List[dict]) -> dict:
    """Call the LLM and return the extraction dict (empty on failure)."""
    key = os.environ.get("EMERGENT_LLM_KEY")
    if not key:
        raise RuntimeError("EMERGENT_LLM_KEY missing")
    from emergentintegrations.llm.chat import LlmChat, UserMessage

    transcript_text = _flatten_transcript(segments, session)
    if not transcript_text.strip() or len(segments) == 0:
        return {
            "diagnosis": "",
            "symptoms": [],
            "prescribed_meds": [],
            "potential_concerns": [],
            "recommended_questions": [],
            "missing_parameters": [
                "Blood Pressure not recorded",
                "Heart Rate not recorded",
                "Body Temperature not recorded",
                "Weight not recorded",
                "Oxygen Saturation not recorded",
            ],
            "compliance_score": 0,
            "risk_level": "Low",
            "allergies": [],
            "summary_note": "No conversation captured yet.",
        }

    chat = LlmChat(
        api_key=key,
        session_id=f"cliniq-extract-{session.get('id','x')}",
        system_message=SYSTEM_PROMPT,
    ).with_model("anthropic", "claude-sonnet-4-6")

    user = UserMessage(text=f"Transcript:\n\n{transcript_text}\n\nReturn the JSON now.")
    try:
        resp = await chat.send_message(user)
    except Exception as e:
        log.warning("Anthropic call failed, falling back to OpenAI: %s", e)
        chat = LlmChat(
            api_key=key,
            session_id=f"cliniq-extract-fb-{session.get('id','x')}",
            system_message=SYSTEM_PROMPT,
        ).with_model("openai", "gpt-5.4")
        resp = await chat.send_message(user)

    raw = str(resp) if resp is not None else ""
    data = _extract_json(raw)
    # Defensive defaults
    data.setdefault("diagnosis", "")
    data.setdefault("symptoms", [])
    data.setdefault("prescribed_meds", [])
    data.setdefault("potential_concerns", [])
    data.setdefault("recommended_questions", [])
    data.setdefault("missing_parameters", [])
    data.setdefault("compliance_score", 0)
    data.setdefault("risk_level", "Low")
    data.setdefault("allergies", [])
    data.setdefault("summary_note", "")
    data = _apply_attribution_defaults(data)
    return data


def annotate_segments_with_callouts(segments: List[dict], symptoms: List[dict]) -> List[dict]:
    """Simple keyword match: mark segments that mention any extracted symptom."""
    triggers = []
    for s in symptoms or []:
        name = (s.get("name") or "").strip()
        if not name:
            continue
        triggers.append((name.lower(), name))
    out = []
    for seg in segments:
        text = (seg.get("text") or "").lower()
        detected = []
        for kw, display in triggers:
            if kw and kw in text:
                detected.append(display)
        seg2 = dict(seg)
        if detected:
            seg2["ai_detected"] = detected
        out.append(seg2)
    return out


def compute_language_mix(segments: List[dict]) -> List[dict]:
    """Return sorted list of {code, name, count, percent}."""
    counts: dict = {}
    total = 0
    for seg in segments:
        lg = seg.get("language")
        if not lg:
            continue
        counts[lg] = counts.get(lg, 0) + 1
        total += 1
    if total == 0:
        return []
    items = []
    for code, cnt in counts.items():
        items.append({
            "code": code,
            "count": cnt,
            "percent": round(100.0 * cnt / total, 1),
        })
    items.sort(key=lambda x: x["percent"], reverse=True)
    return items
