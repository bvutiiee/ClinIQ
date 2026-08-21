import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Chunked audio recorder — records N-second webm/opus blobs sequentially and
 * emits each blob as a callable. Each blob is a valid independent container
 * because we stop and restart MediaRecorder for every slice (small ~50ms
 * gap between chunks is acceptable for consultation transcription).
 */
export function useChunkedRecorder({ chunkMs = 4000, onChunk }) {
  const [isRecording, setRecording] = useState(false);
  const [error, setError] = useState(null);
  const [stream, setStream] = useState(null);
  const streamRef = useRef(null);
  const recRef = useRef(null);
  const timerRef = useRef(null);
  const seqRef = useRef(0);
  const stoppingRef = useRef(false);
  const onChunkRef = useRef(onChunk);
  onChunkRef.current = onChunk;

  const _cycle = useCallback(() => {
    if (!streamRef.current) return;
    const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : "audio/webm";
    const rec = new MediaRecorder(streamRef.current, { mimeType: mime });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
    rec.onstop = () => {
      if (chunks.length === 0) return;
      const blob = new Blob(chunks, { type: mime });
      const seq = seqRef.current++;
      try { onChunkRef.current?.(blob, seq); } catch (err) { console.error(err); }
      if (!stoppingRef.current) _cycle();
    };
    recRef.current = rec;
    rec.start();
    timerRef.current = setTimeout(() => {
      if (recRef.current && recRef.current.state !== "inactive") {
        recRef.current.stop();
      }
    }, chunkMs);
  }, [chunkMs]);

  const start = useCallback(async () => {
    if (isRecording) return;
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      });
      streamRef.current = stream;
      setStream(stream);
      stoppingRef.current = false;
      seqRef.current = 0;
      setRecording(true);
      _cycle();
    } catch (e) {
      setError(e.message || String(e));
      setRecording(false);
    }
  }, [isRecording, _cycle]);

  const stop = useCallback(() => {
    stoppingRef.current = true;
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (recRef.current && recRef.current.state !== "inactive") {
      try { recRef.current.stop(); } catch {}
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setStream(null);
    setRecording(false);
  }, []);

  useEffect(() => () => stop(), [stop]);

  return { isRecording, start, stop, error, stream };
}
