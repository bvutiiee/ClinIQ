"""OpenAI Whisper via emergentintegrations. Multi-language auto-detect.
Supports word-level timestamps via response_format='verbose_json' +
timestamp_granularities=['word'].
"""
from __future__ import annotations

import io
import logging
import os
from typing import Optional

log = logging.getLogger(__name__)

_stt = None


def _get_stt():
    global _stt
    if _stt is None:
        from emergentintegrations.llm.openai import OpenAISpeechToText
        key = os.environ.get("EMERGENT_LLM_KEY")
        if not key:
            raise RuntimeError("EMERGENT_LLM_KEY missing from environment")
        _stt = OpenAISpeechToText(api_key=key)
    return _stt


async def transcribe_wav(
    wav_bytes: bytes,
    hint_language: Optional[str] = None,
    with_word_timestamps: bool = True,
) -> dict:
    """Transcribe a WAV blob.

    Returns:
      {"text": str, "language": str|None, "duration": float, "words": [{start,end,word}, ...]}
    """
    stt = _get_stt()
    file_obj = io.BytesIO(wav_bytes)
    file_obj.name = "chunk.wav"
    kwargs = {
        "file": file_obj,
        "model": "whisper-1",
        "response_format": "verbose_json",
        "temperature": 0.0,
    }
    if with_word_timestamps:
        kwargs["timestamp_granularities"] = ["word"]
    if hint_language:
        kwargs["language"] = hint_language
    try:
        resp = await stt.transcribe(**kwargs)
    except Exception as e:
        log.warning("Whisper transcription failed: %s", e)
        return {"text": "", "language": None, "duration": 0.0, "words": []}

    text = getattr(resp, "text", "") or ""
    lang = getattr(resp, "language", None)
    duration = float(getattr(resp, "duration", 0.0) or 0.0)

    words = []
    raw_words = getattr(resp, "words", None) or []
    for w in raw_words:
        # w may be a pydantic model or dict; be defensive
        try:
            words.append({
                "word": (getattr(w, "word", None) if not isinstance(w, dict) else w.get("word", "")) or "",
                "start": float(getattr(w, "start", None) if not isinstance(w, dict) else w.get("start", 0.0) or 0.0),
                "end":   float(getattr(w, "end",   None) if not isinstance(w, dict) else w.get("end",   0.0) or 0.0),
            })
        except Exception:
            continue

    return {
        "text": text.strip(),
        "language": lang,
        "duration": duration,
        "words": words,
    }
