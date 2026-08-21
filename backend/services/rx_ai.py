"""Rx AI intelligence — contextual ranking + dose/instruction suggestions +
patient-friendly plan generation.

DESIGN CONTRACTS (per product brief):
1. AI NEVER invents medicine names — inputs are always from verified repo.
2. AI suggestions are visibly labeled and preserved separately from doctor's final.
3. Numerical dosages in patient plan MUST preserve exact values from the Rx.
4. Multilingual patient plan translates natural language only — medicine names,
   strengths, and doses stay verbatim.
"""
from __future__ import annotations

import json
import logging
import os
import re
from typing import Any, Dict, List, Optional

log = logging.getLogger(__name__)


def _extract_json(raw: str) -> dict:
    """Reuse the pattern from clinical_ai — handles code fences + prose."""
    if not raw:
        return {}
    m = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", raw, re.DOTALL)
    if m:
        raw = m.group(1)
    start = raw.find("{")
    if start < 0:
        return {}
    depth = 0
    for i in range(start, len(raw)):
        if raw[i] == "{":
            depth += 1
        elif raw[i] == "}":
            depth -= 1
            if depth == 0:
                try:
                    return json.loads(raw[start : i + 1])
                except Exception as e:
                    log.warning("Rx AI JSON parse failed: %s", e)
                    return {}
    return {}


async def _call_llm(system: str, user: str, session_id: str, model: str = "claude-sonnet-4-6") -> str:
    key = os.environ.get("EMERGENT_LLM_KEY")
    if not key:
        raise RuntimeError("EMERGENT_LLM_KEY missing")
    from emergentintegrations.llm.chat import LlmChat, UserMessage

    chat = LlmChat(api_key=key, session_id=session_id, system_message=system).with_model(
        "anthropic", model
    )
    try:
        resp = await chat.send_message(UserMessage(text=user))
        return str(resp) if resp is not None else ""
    except Exception as e:
        log.warning("Rx AI Anthropic call failed, falling back to OpenAI: %s", e)
        chat2 = LlmChat(api_key=key, session_id=session_id + "-fb", system_message=system).with_model(
            "openai", "gpt-5.4"
        )
        resp = await chat2.send_message(UserMessage(text=user))
        return str(resp) if resp is not None else ""


# ------------------------------------------------------------------------------
# 1. Contextual ranking of medicine candidates
# ------------------------------------------------------------------------------
RANK_PROMPT = """You are CliniQ's contextual medicine ranking assistant.
You are given a shortlist of VERIFIED medicine candidates (their names come from
a trusted formulary — you cannot add or invent medicines) and a structured
consultation context. Re-rank the candidates by clinical relevance to the current
consultation. Explain each ranking briefly.

Output ONLY valid JSON (no prose, no code fences):
{
  "ranking": [
    { "id": "med_id_from_candidates", "reason": "short 1-line reason (≤80 chars)" }
  ]
}

Rules:
- Include EVERY id from candidates. Do NOT invent new ids.
- Preserve the id exactly as given.
- If no context signal is relevant, return the candidates in original order.
"""


async def rank_medicines(
    candidates: List[dict],
    consultation_context: dict,
    session_id: str = "rx-rank",
) -> List[dict]:
    """Re-rank candidates by clinical relevance. Returns candidates augmented
    with `ai_rank_reason`. If AI fails, returns candidates in original order.
    """
    if not candidates or len(candidates) < 2:
        return candidates
    payload = {
        "candidates": [
            {
                "id": c["id"],
                "brand": c.get("brand"),
                "generic": c["generic"],
                "strength": c.get("strength"),
                "form": c.get("form"),
                "common_indications": c.get("common_indications", []),
            }
            for c in candidates
        ],
        "consultation": consultation_context,
    }
    try:
        raw = await _call_llm(RANK_PROMPT, json.dumps(payload), session_id=session_id)
        data = _extract_json(raw)
    except Exception as e:
        log.warning("rank_medicines LLM failed: %s", e)
        return candidates

    ranking = data.get("ranking") or []
    if not ranking:
        return candidates
    by_id = {c["id"]: c for c in candidates}
    ranked_ids = []
    for r in ranking:
        rid = r.get("id")
        if rid and rid in by_id and rid not in ranked_ids:
            ranked_ids.append(rid)
    # Append any candidates the LLM dropped (safety: never lose a candidate)
    for c in candidates:
        if c["id"] not in ranked_ids:
            ranked_ids.append(c["id"])

    out = []
    reasons = {r.get("id"): (r.get("reason") or "").strip()[:120] for r in ranking}
    for rid in ranked_ids:
        c = dict(by_id[rid])
        if reasons.get(rid):
            c["ai_rank_reason"] = reasons[rid]
        out.append(c)
    return out


# ------------------------------------------------------------------------------
# 2. Dose / frequency / duration / instruction suggestions for a specific med
# ------------------------------------------------------------------------------
SUGGEST_PROMPT = """You are CliniQ's prescription detail assistant.
You are given a specific VERIFIED medicine and structured consultation context.
Suggest common adult prescription details based on standard clinical practice.

Output ONLY valid JSON (no prose, no code fences):
{
  "dose": "e.g. 1 tablet",
  "frequency": "e.g. 1-0-1 (morning-afternoon-night)",
  "duration": "e.g. 3 days",
  "route": "e.g. Oral",
  "food_instruction": "Before food | After food | With food | Empty stomach | N/A",
  "purpose": "One short line describing why this is prescribed (patient-facing)",
  "patient_instruction": "One clear sentence for the patient in simple English",
  "precautions": "Optional short warning (≤120 chars), or empty string"
}

Rules:
- Use the medicine's `common_adult_dose`, `common_frequency`, `common_duration`,
  and `food_instruction` from the formulary as your baseline.
- Adjust ONLY if the consultation context strongly suggests otherwise.
- NEVER change the medicine identity, strength, or form.
- Keep patient_instruction plain and non-alarming.
"""


async def suggest_medication_details(
    medicine: dict,
    consultation_context: dict,
    session_id: str = "rx-suggest",
) -> dict:
    """Suggest structured details for a selected medicine.

    Returns dict with keys:
      dose, frequency, duration, route, food_instruction,
      purpose, patient_instruction, precautions
    Falls back to formulary defaults if AI fails.
    """
    baseline = {
        "dose": medicine.get("common_adult_dose") or "",
        "frequency": medicine.get("common_frequency") or "",
        "duration": medicine.get("common_duration") or "",
        "route": medicine.get("route") or "Oral",
        "food_instruction": medicine.get("food_instruction") or "",
        "purpose": "",
        "patient_instruction": "",
        "precautions": "",
    }
    payload = {
        "medicine": {
            "id": medicine["id"],
            "brand": medicine.get("brand"),
            "generic": medicine["generic"],
            "strength": medicine.get("strength"),
            "form": medicine.get("form"),
            "route": medicine.get("route"),
            "common_adult_dose": medicine.get("common_adult_dose"),
            "common_frequency": medicine.get("common_frequency"),
            "common_duration": medicine.get("common_duration"),
            "food_instruction": medicine.get("food_instruction"),
            "common_indications": medicine.get("common_indications", []),
        },
        "consultation": consultation_context,
    }
    try:
        raw = await _call_llm(SUGGEST_PROMPT, json.dumps(payload), session_id=session_id)
        data = _extract_json(raw)
    except Exception as e:
        log.warning("suggest_medication_details LLM failed: %s", e)
        return baseline
    # Merge with baseline — never drop existing values
    for k in baseline.keys():
        v = data.get(k)
        if v is not None and str(v).strip():
            baseline[k] = str(v).strip()
    return baseline


# ------------------------------------------------------------------------------
# 3. Patient-friendly medication plan (with multilingual support)
# ------------------------------------------------------------------------------
PATIENT_PLAN_PROMPT = """You are CliniQ's patient education assistant.
Convert a doctor's confirmed prescription into a friendly, plain-language
medication plan the patient can understand.

CRITICAL RULES:
1. Preserve medicine names, strengths, and doses EXACTLY — do not translate them.
   Example: "Paracetamol 500mg" stays "Paracetamol 500mg" even in Hindi output.
2. Preserve numerical dosages EXACTLY (1 tablet, 5ml, etc.).
3. Translate only the explanatory prose (purpose, timing hints, instructions).
4. Use simple, non-alarming language. Do NOT add medical advice not in the input.
5. For target_language:
   - "en": English
   - "hi": Hindi (Devanagari script)

Output ONLY valid JSON (no prose, no code fences):
{
  "medications": [
    {
      "medicine_display": "<verbatim brand + generic + strength + form>",
      "purpose_simple": "<why the patient is taking it — one line>",
      "timing": "<simple morning/afternoon/evening/night description>",
      "food_hint": "<Before food | After food | With food | Any time>",
      "duration_simple": "<e.g. 'for 3 days' or 'until finished'>",
      "instruction_simple": "<one clear sentence>",
      "precaution_simple": "<optional short warning or empty>"
    }
  ],
  "general_instructions": "<friendly summary/one-line encouragement>",
  "follow_up_simple": "<if follow-up specified in Rx, simple version; else empty>"
}
"""


async def generate_patient_plan(
    prescription: dict,
    target_language: str = "en",
    session_id: str = "rx-plan",
) -> dict:
    """Generate a patient-friendly plan in the target language.

    Preserves medicine names/doses verbatim; translates only prose.
    """
    if target_language not in ("en", "hi"):
        target_language = "en"

    # Build input safely — pass only the fields the LLM should see
    meds_input = []
    for m in prescription.get("meds") or []:
        display_parts = [m.get("brand") or m.get("name") or ""]
        if m.get("generic") and m.get("generic") != m.get("brand"):
            display_parts.append(f"({m['generic']})")
        if m.get("strength"):
            display_parts.append(m["strength"])
        if m.get("form"):
            display_parts.append(m["form"])
        display = " ".join(p for p in display_parts if p).strip()
        meds_input.append({
            "display": display,
            "dose": m.get("dose"),
            "frequency": m.get("frequency"),
            "duration": m.get("duration"),
            "route": m.get("route"),
            "food_instruction": m.get("food_instruction"),
            "purpose": m.get("purpose"),
            "patient_instruction": m.get("patient_instruction"),
            "precautions": m.get("precautions"),
        })

    payload = {
        "target_language": target_language,
        "diagnosis": prescription.get("diagnosis"),
        "follow_up": prescription.get("follow_up"),
        "general_instructions": prescription.get("instructions"),
        "medications": meds_input,
    }
    try:
        raw = await _call_llm(PATIENT_PLAN_PROMPT, json.dumps(payload), session_id=session_id)
        data = _extract_json(raw)
    except Exception as e:
        log.warning("generate_patient_plan LLM failed: %s", e)
        data = {}
    # Fallback: build from raw fields if AI failed
    if not data.get("medications"):
        data = {
            "medications": [
                {
                    "medicine_display": m["display"],
                    "purpose_simple": m.get("purpose") or "",
                    "timing": m.get("frequency") or "",
                    "food_hint": m.get("food_instruction") or "",
                    "duration_simple": m.get("duration") or "",
                    "instruction_simple": m.get("patient_instruction") or "",
                    "precaution_simple": m.get("precautions") or "",
                }
                for m in meds_input
            ],
            "general_instructions": prescription.get("instructions") or "",
            "follow_up_simple": prescription.get("follow_up") or "",
        }
    data["language"] = target_language
    return data
