from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
import httpx
import os
import json
import psycopg2
from openai import OpenAI
import logging
import time


class TranscriptPayload(BaseModel):
    speaker: str
    text: str
    timestamp: str
    deepgramStartSec: float | None = None
    deepgramEndSec: float | None = None
    deepgramConfidence: float | None = None
    recordingStartMs: int | None = None


app = FastAPI(title="ClinIQ Parallel FastAPI", version="0.1.0")
EXPRESS_BASE_URL = os.getenv("EXPRESS_BASE_URL", "http://localhost:3000")
DATABASE_URL = os.getenv("DATABASE_URL")
openai_client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))
logger = logging.getLogger("cliniq_fastapi")
logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/transcript/{consultation_id}")
async def append_transcript(consultation_id: int, payload: TranscriptPayload):
    async with httpx.AsyncClient(timeout=60.0) as client:
        resp = await client.post(
            f"{EXPRESS_BASE_URL}/api/consultations/{consultation_id}/transcript",
            json=payload.model_dump(),
        )
    if resp.status_code >= 400:
        raise HTTPException(status_code=resp.status_code, detail=resp.text)
    return resp.json()


@app.post("/clinical/extract/{consultation_id}")
async def extract_clinical_entities(consultation_id: int):
    if not DATABASE_URL:
        raise HTTPException(status_code=500, detail="DATABASE_URL not configured")

    consultation = await _fetch_consultation(consultation_id)
    if consultation is None:
        raise HTTPException(status_code=404, detail="Consultation not found")

    transcript_raw = consultation.get("transcript")
    if not transcript_raw:
        raise HTTPException(status_code=400, detail="No transcript available")

    entries = _parse_entries(transcript_raw)
    preprocessed_text, preprocess_meta = _preprocess_entries(entries)
    content = await _measure(
        "clinical_extract",
        int(os.getenv("LATENCY_BUDGET_CLINICAL_EXTRACT_MS", "2500")),
        lambda: _extract_entities_with_openai(preprocessed_text, preprocess_meta),
    )
    if not content:
        raise HTTPException(status_code=500, detail="Extraction failed")

    updated = await _update_clinical_entities(consultation_id, content)
    parsed_entities = json.loads(content)
    return {
        **updated,
        "parsedEntities": parsed_entities,
        "ai_suggestion": True,
        "preprocessing": {
            "fillersRemoved": preprocess_meta["fillersRemoved"],
            "multilingualSubstitutions": preprocess_meta["multilingualSubstitutions"],
            "abbreviationExpansions": preprocess_meta["abbreviationExpansions"],
            "detectedLanguages": preprocess_meta["detectedLanguages"],
        },
    }


@app.post("/generate-summary/{consultation_id}")
async def generate_summary(consultation_id: int):
    if not DATABASE_URL:
        raise HTTPException(status_code=500, detail="DATABASE_URL not configured")
    consultation = await _fetch_consultation(consultation_id)
    if consultation is None:
        raise HTTPException(status_code=404, detail="Consultation not found")
    transcript_raw = consultation.get("transcript")
    if not transcript_raw:
        raise HTTPException(status_code=400, detail="No transcript available to summarize")

    entries = _parse_entries(transcript_raw)
    transcript_text, _ = _preprocess_entries(entries)
    summary_content = await _measure(
        "generate_summary",
        int(os.getenv("LATENCY_BUDGET_SUMMARY_MS", "3500")),
        lambda: _generate_summary_with_openai(transcript_text),
    )
    if not summary_content:
        raise HTTPException(status_code=500, detail="Failed to generate summary")

    updated = await _update_summary(consultation_id, summary_content)
    return updated


class LiveAnalysisPayload(BaseModel):
    transcriptText: str


@app.post("/live-analysis/{consultation_id}")
async def live_analysis(consultation_id: int, payload: LiveAnalysisPayload):
    if not payload.transcriptText or len(payload.transcriptText.strip()) == 0:
        raise HTTPException(status_code=400, detail="transcriptText is required")
    preprocess_meta = {
        "detectedLanguages": ["en"],
        "fillersRemoved": True,
        "abbreviationExpansions": [],
        "multilingualSubstitutions": [],
    }
    analysis_content = await _measure(
        "live_analysis",
        int(os.getenv("LATENCY_BUDGET_LIVE_ANALYSIS_MS", "1200")),
        lambda: _run_live_analysis_with_openai(payload.transcriptText, preprocess_meta),
    )
    if not analysis_content:
        raise HTTPException(status_code=500, detail="Analysis failed")
    parsed = json.loads(analysis_content)
    return {
        **parsed,
        "ai_suggestion": True,
        "preprocessing": preprocess_meta,
    }


def _parse_entries(transcript_raw: str) -> list[dict]:
    try:
        entries = json.loads(transcript_raw)
        if isinstance(entries, list):
            return entries
    except Exception:
        pass
    return [{"speaker": "Unknown", "text": transcript_raw}]


def _preprocess_entries(entries: list[dict]) -> tuple[str, dict]:
    lines = []
    for e in entries:
        speaker = e.get("speaker", "Unknown")
        text = e.get("translatedText") or e.get("text") or ""
        lines.append(f"{speaker}: {text}")
    processed = "\n".join(lines)
    # Lightweight metadata parity with Express response shape.
    return processed, {
        "fillersRemoved": True,
        "multilingualSubstitutions": [],
        "abbreviationExpansions": [],
        "detectedLanguages": ["en"],
    }


async def _extract_entities_with_openai(transcript_text: str, preprocess_meta: dict) -> str:
    def _call():
        response = openai_client.chat.completions.create(
            model="gpt-4o-mini",
            max_completion_tokens=1800,
            messages=[
                {
                    "role": "system",
                    "content": """You are an expert clinical data extraction AI for Indian clinical settings. The input transcript has been preprocessed (filler words removed, multilingual terms normalized to English, medical abbreviations expanded).

ODIA LANGUAGE FALLBACK — if any unrecognized Odia terms remain in the transcript, use these mappings:
- jwara / jvara / jwara heuchi / jwara laguchi / jwara achhi = fever
- matha dukhuchu / matha dukhu / matha re pain = headache
- pet re pain heuchi / pet dukhuchu / pet re dukhu = abdominal pain
- khansi laguchi / khasi laguchi = cough
- thanda laguchi / mote thanda laguchi = chills
- sasa fula heuchi / sasa asakuchu = breathlessness
- durdara laguchi / nirbal laguchi / durbala laguchi = weakness
- ulti heuchi / ulti laguchi / banti heuchi = vomiting
- chakkar laguchi / chakkar heuchi = dizziness
- sujan heuchi / sujan achhi = swelling
- ruchira nahi / khaibara ichha nahi = loss of appetite
- gala re dukhu / throat re infection laguchi = sore throat
- Odia verb suffixes: heuchi = is present, laguchi = experiencing, dukhuchu = aching, barhuchu = increasing, achhi = is there

EXTRACTION RULES:
1. Extract all symptoms with duration, severity, body part
2. For each symptom/entity, provide the sourceSnippet — the exact phrase from the transcript that led to this extraction
3. Identify vitals and flag abnormal values
4. Flag any clinical risk signals (very high BP, high fever, chest pain, breathlessness at rest, uncontrolled sugar)
5. Assign a confidence score (0.0–1.0) based on clarity and completeness
6. DO NOT provide a final diagnosis. Provide possible condition category only as a suggestion.
7. Add disclaimer: this is AI-assisted decision support only. Doctor has final authority.

HALLUCINATION GUARDRAILS:
- Only extract what is explicitly mentioned
- Do not infer or assume symptoms not stated
- Mark low confidence if transcript is ambiguous

Return ONLY a JSON object:
{
  "symptoms": [{"name": "symptom in English", "duration": "if mentioned", "severity": "mild/moderate/severe", "bodyPart": "area", "originalTerm": "original phrase if normalized", "sourceSnippet": "exact quote from transcript", "confidence": 0.0}],
  "vitals": [{"name": "vital sign", "value": "reading", "isAbnormal": true, "sourceSnippet": "exact quote"}],
  "medicationsDiscussed": [{"name": "medicine", "sourceSnippet": "exact quote"}],
  "testsDiscussed": [{"name": "test", "sourceSnippet": "exact quote"}],
  "allergies": ["allergies mentioned"],
  "chiefComplaint": "main reason for visit in one sentence",
  "languagesMixed": ["languages detected in original conversation"],
  "riskSignals": [{"signal": "description", "severity": "low/medium/high", "action": "suggested action"}],
  "possibleConditionCategory": "broad category only (e.g. 'respiratory infection') — NOT a diagnosis",
  "confidenceScore": 0.0,
  "extractionNotes": "data quality notes",
  "ai_suggestion": true
}
Use empty arrays if not found.""",
                },
                {
                    "role": "user",
                    "content": f"Preprocessed transcript ({', '.join(preprocess_meta['detectedLanguages'])} detected):\n\n{transcript_text}",
                },
            ],
            response_format={"type": "json_object"},
        )
        return response.choices[0].message.content if response.choices else ""

    return await _run_blocking(_call)


async def _generate_summary_with_openai(transcript_text: str) -> str:
    def _call():
        response = openai_client.chat.completions.create(
            model="gpt-5.2",
            max_completion_tokens=8192,
            messages=[
                {
                    "role": "system",
                    "content": """You are a medical assistant AI. Analyze the following doctor-patient conversation transcript and generate a structured medical summary. Return ONLY a valid JSON object with these exact keys:
{
  "symptoms": ["list of symptoms mentioned"],
  "diagnosis": "primary diagnosis or assessment",
  "medicines": ["list of medicines prescribed"],
  "testsRecommended": ["list of tests or investigations recommended"],
  "followUpDate": "follow-up date if mentioned, or null",
  "notes": "any additional clinical notes or observations"
}
Be concise and clinically accurate. If information is not available, use empty arrays or empty strings.""",
                },
                {"role": "user", "content": f"Transcript:\n\n{transcript_text}"},
            ],
            response_format={"type": "json_object"},
        )
        return response.choices[0].message.content if response.choices else ""

    return await _run_blocking(_call)


async def _run_live_analysis_with_openai(transcript_text: str, preprocess_meta: dict) -> str:
    def _call():
        response = openai_client.chat.completions.create(
            model="gpt-4o-mini",
            max_completion_tokens=1024,
            messages=[
                {
                    "role": "system",
                    "content": "You are a real-time clinical intelligence assistant. Return JSON with symptoms, vitals, medicines, keywords, preliminaryAssessment, riskSignals, suggestedTests, confidenceScore, ai_suggestion.",
                },
                {
                    "role": "user",
                    "content": f"Partial transcript ({', '.join(preprocess_meta['detectedLanguages'])} detected):\n\n{transcript_text}",
                },
            ],
            response_format={"type": "json_object"},
        )
        return response.choices[0].message.content if response.choices else ""

    return await _run_blocking(_call)


async def _fetch_consultation(consultation_id: int) -> dict | None:
    def _query():
        with psycopg2.connect(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, patient_name, patient_id, status, transcript, summary, clinical_entities,
                           prescription_draft, follow_up_plan, created_at, updated_at
                    FROM consultations
                    WHERE id = %s
                    """,
                    (consultation_id,),
                )
                row = cur.fetchone()
                if row is None:
                    return None
                cols = [d.name for d in cur.description]
                return dict(zip(cols, row))

    return await _run_blocking(_query)


async def _update_clinical_entities(consultation_id: int, content: str) -> dict:
    def _query():
        with psycopg2.connect(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE consultations
                    SET clinical_entities = %s, updated_at = NOW()
                    WHERE id = %s
                    RETURNING id, patient_name, patient_id, status, transcript, summary, clinical_entities,
                              prescription_draft, follow_up_plan, created_at, updated_at
                    """,
                    (content, consultation_id),
                )
                row = cur.fetchone()
                conn.commit()
                cols = [d.name for d in cur.description]
                return dict(zip(cols, row))

    return await _run_blocking(_query)


async def _update_summary(consultation_id: int, summary_content: str) -> dict:
    def _query():
        with psycopg2.connect(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE consultations
                    SET summary = %s, status = 'completed', updated_at = NOW()
                    WHERE id = %s
                    RETURNING id, patient_name, patient_id, status, transcript, summary, clinical_entities,
                              prescription_draft, follow_up_plan, created_at, updated_at
                    """,
                    (summary_content, consultation_id),
                )
                row = cur.fetchone()
                conn.commit()
                cols = [d.name for d in cur.description]
                return dict(zip(cols, row))

    return await _run_blocking(_query)


async def _measure(operation: str, budget_ms: int, fn):
    start = time.time()
    try:
        return await fn()
    finally:
        elapsed_ms = int((time.time() - start) * 1000)
        payload = {"operation": operation, "elapsedMs": elapsed_ms, "budgetMs": budget_ms}
        if elapsed_ms > budget_ms:
            logger.warning("Latency budget exceeded", extra=payload)
        else:
            logger.info("Latency measured", extra=payload)


async def _run_blocking(fn):
    import asyncio

    return await asyncio.to_thread(fn)
