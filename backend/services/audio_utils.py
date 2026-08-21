"""Audio conversion helpers: browser webm/opus → 16kHz mono float32 numpy.

Uses ffmpeg stdin/stdout pipes (no tempfiles) — avoids `/tmp` churn under
sustained streaming.
"""
from __future__ import annotations

import asyncio
import io
import wave
from typing import Tuple

import numpy as np

TARGET_SR = 16000


async def _run_ffmpeg(input_bytes: bytes) -> bytes:
    """Convert arbitrary audio bytes to 16-bit PCM WAV mono @ 16 kHz via ffmpeg.

    Reads container/codec from the stream headers on stdin, writes WAV on
    stdout. No filesystem I/O.
    """
    proc = await asyncio.create_subprocess_exec(
        "ffmpeg",
        "-y",
        "-loglevel", "error",
        "-i", "pipe:0",
        "-ac", "1",
        "-ar", str(TARGET_SR),
        "-acodec", "pcm_s16le",
        "-f", "wav",
        "pipe:1",
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout, stderr = await proc.communicate(input=input_bytes)
    if proc.returncode != 0:
        # sanitized — no filesystem paths
        raise RuntimeError("ffmpeg decode failed")
    return stdout


def _wav_bytes_to_float32(wav_bytes: bytes) -> Tuple[np.ndarray, int]:
    with wave.open(io.BytesIO(wav_bytes), "rb") as w:
        n = w.getnframes()
        raw = w.readframes(n)
        sr = w.getframerate()
        sw = w.getsampwidth()
        ch = w.getnchannels()
    if sw != 2:
        raise ValueError("Expected 16-bit PCM WAV")
    pcm = np.frombuffer(raw, dtype=np.int16)
    if ch > 1:
        pcm = pcm.reshape(-1, ch).mean(axis=1).astype(np.int16)
    audio = pcm.astype(np.float32) / 32768.0
    return audio, sr


async def decode_audio_chunk(raw: bytes, in_ext: str = "webm") -> Tuple[np.ndarray, int, bytes]:
    """Return (float32 mono audio @16kHz, sample_rate, wav_bytes).

    `in_ext` is kept for API compatibility but ffmpeg autodetects from the
    stream headers on stdin, so it's unused here.
    """
    wav_bytes = await _run_ffmpeg(raw)
    audio, sr = _wav_bytes_to_float32(wav_bytes)
    return audio, sr, wav_bytes
