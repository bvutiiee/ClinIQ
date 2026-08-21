"""Unsupervised speaker diarization + embedding profiling for CliniQ.

Uses Resemblyzer's VoiceEncoder (256-d embeddings, CPU-friendly, language-independent).
Provides both:
  - `embed_utterance(audio)`        → one embedding for the whole chunk (fallback)
  - `partial_embeddings(audio)`     → per sub-window (start, end, embedding) list
    aligned to the *input* audio timeline (no silence trimming), enabling
    within-chunk sub-window diarization and word-level alignment against
    Whisper timestamps.
"""
from __future__ import annotations

import logging
import threading
from typing import List, Optional, Tuple

import numpy as np

log = logging.getLogger(__name__)

# --- Voice Encoder (singleton, lazy) ------------------------------------------------
_encoder = None
_encoder_lock = threading.Lock()


def _get_encoder():
    global _encoder
    if _encoder is None:
        with _encoder_lock:
            if _encoder is None:
                from resemblyzer import VoiceEncoder
                log.info("Loading Resemblyzer VoiceEncoder (CPU)...")
                _encoder = VoiceEncoder(device="cpu", verbose=False)
                log.info("VoiceEncoder loaded.")
    return _encoder


# --- Constants --------------------------------------------------------------------
SIMILARITY_THRESHOLD = 0.72   # bind to existing speaker if sim >= this
NEW_SPEAKER_MAX_SIM = 0.55    # allocate a new speaker only if best_sim <= this
                              # (in-between zone: weak-bind to best existing → reduces
                              #  spurious allocations on transition/mixed windows)
OVERLAP_MARGIN = 0.10
SECONDARY_THRESHOLD = 0.55
MIN_SPEECH_SEC = 0.6
SR = 16000


def _preprocess(audio: np.ndarray, trim_silence: bool = True) -> Optional[np.ndarray]:
    """Resemblyzer's `preprocess_wav` API in v0.1.4 doesn't expose a trim toggle,
    so we replicate its steps manually to control silence-trimming (which
    would break sub-window timestamp alignment).
    """
    try:
        from resemblyzer.audio import normalize_volume, trim_long_silences
        from resemblyzer.hparams import audio_norm_target_dBFS
    except Exception as e:
        log.warning("resemblyzer import failed: %s", e)
        return None
    if audio is None or len(audio) == 0:
        return None
    wav = audio.astype(np.float32)
    # Guard: avoid divide-by-zero warnings on all-silence chunks
    if float(np.max(np.abs(wav))) < 1e-4:
        return None
    try:
        wav = normalize_volume(wav, audio_norm_target_dBFS, increase_only=True)
        if trim_silence:
            wav = trim_long_silences(wav)
    except Exception as e:
        log.warning("preprocess failed: %s", e)
        return None
    if wav is None or len(wav) < int(MIN_SPEECH_SEC * SR):
        return None
    return wav.astype(np.float32)


def embed_utterance(audio: np.ndarray) -> Optional[np.ndarray]:
    """One 256-d L2-normalized embedding for the whole utterance."""
    wav = _preprocess(audio, trim_silence=True)
    if wav is None:
        return None
    enc = _get_encoder()
    emb = enc.embed_utterance(wav)
    return np.asarray(emb, dtype=np.float32)


def partial_embeddings(audio: np.ndarray, rate: float = 1.6) -> Optional[List[dict]]:
    """Return per-sub-window embeddings aligned to the *input* audio timeline.

    `rate` = partials-per-second. Higher → more overlap. Window is fixed at 1.6s
    (Resemblyzer's internal partials_n_frames).

    Each item: {"start": seconds, "end": seconds, "embedding": np.ndarray(256,)}
    """
    wav = _preprocess(audio, trim_silence=False)
    if wav is None:
        return None
    enc = _get_encoder()
    try:
        _, partials, splits = enc.embed_utterance(wav, return_partials=True, rate=rate)
    except Exception as e:
        log.warning("embed_utterance(partials) failed: %s — falling back to single embed", e)
        emb = np.asarray(enc.embed_utterance(wav), dtype=np.float32)
        return [{"start": 0.0, "end": len(wav) / SR, "embedding": emb}]
    out: List[dict] = []
    for emb, sl in zip(partials, splits):
        out.append({
            "start": float(sl.start) / SR,
            "end":   float(sl.stop)  / SR,
            "embedding": np.asarray(emb, dtype=np.float32),
        })
    return out


def cosine(a: np.ndarray, b: np.ndarray) -> float:
    na = float(np.linalg.norm(a))
    nb = float(np.linalg.norm(b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return float(np.dot(a, b) / (na * nb))


def match_speaker(
    embedding: np.ndarray,
    known_speakers: List[dict],
) -> Tuple[Optional[str], float, bool, List[Tuple[str, float]]]:
    """Two-tier decision:
       - best_sim >= SIMILARITY_THRESHOLD → bind to that speaker
       - best_sim <= NEW_SPEAKER_MAX_SIM  → return None (caller allocates new)
       - in-between (uncertain zone)      → weak-bind to best existing
                                            (avoids spurious allocations on
                                             transition / mixed-voice windows)
    """
    if not known_speakers:
        return None, 0.0, False, []
    sims: List[Tuple[str, float]] = []
    for sp in known_speakers:
        centroid = np.asarray(sp["embedding_centroid"], dtype=np.float32)
        sims.append((sp["speaker_id"], cosine(embedding, centroid)))
    sims.sort(key=lambda x: x[1], reverse=True)
    best_id, best_sim = sims[0]
    overlap = False
    if len(sims) >= 2:
        second_sim = sims[1][1]
        if best_sim >= SECONDARY_THRESHOLD and second_sim >= SECONDARY_THRESHOLD:
            if (best_sim - second_sim) <= OVERLAP_MARGIN:
                overlap = True
    if best_sim >= SIMILARITY_THRESHOLD:
        return best_id, best_sim, overlap, sims
    if best_sim <= NEW_SPEAKER_MAX_SIM:
        return None, best_sim, overlap, sims
    # uncertain zone → weak-bind to best existing
    return best_id, best_sim, overlap, sims


def update_centroid(
    old_centroid: List[float],
    old_count: int,
    new_embedding: np.ndarray,
) -> List[float]:
    old = np.asarray(old_centroid, dtype=np.float32)
    n = max(old_count, 1)
    updated = (old * n + new_embedding) / (n + 1)
    norm = np.linalg.norm(updated)
    if norm > 0:
        updated = updated / norm
    return updated.astype(np.float32).tolist()


def merge_windows_into_segments(
    windows_with_speakers: List[dict],
) -> List[dict]:
    """Collapse consecutive same-speaker sub-windows into contiguous segments.

    Input items: {"start", "end", "speaker_id", "similarity", "overlap"}
    Returns segments: {"start", "end", "speaker_id", "similarity" (mean), "overlap"}
    """
    if not windows_with_speakers:
        return []
    out: List[dict] = []
    current = dict(windows_with_speakers[0])
    current["_sims"] = [current.get("similarity", 0.0)]
    for w in windows_with_speakers[1:]:
        if w["speaker_id"] == current["speaker_id"]:
            current["end"] = w["end"]
            current["_sims"].append(w.get("similarity", 0.0))
            current["overlap"] = current.get("overlap", False) or w.get("overlap", False)
        else:
            current["similarity"] = float(np.mean(current["_sims"])) if current["_sims"] else 0.0
            current.pop("_sims", None)
            out.append(current)
            current = dict(w)
            current["_sims"] = [current.get("similarity", 0.0)]
    current["similarity"] = float(np.mean(current["_sims"])) if current["_sims"] else 0.0
    current.pop("_sims", None)
    out.append(current)
    return out
