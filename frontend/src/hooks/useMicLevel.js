import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Tap into a MediaStream and expose a smoothed 0..1 level via callback ref.
 * Used purely for the mic-level meter UI (independent of the chunked recorder).
 */
export function useMicLevel(stream) {
  const [level, setLevel] = useState(0);
  const rafRef = useRef(null);
  const analyserRef = useRef(null);
  const ctxRef = useRef(null);
  const srcRef = useRef(null);

  const stop = useCallback(() => {
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    if (srcRef.current) { try { srcRef.current.disconnect(); } catch {} srcRef.current = null; }
    if (analyserRef.current) { try { analyserRef.current.disconnect(); } catch {} analyserRef.current = null; }
    if (ctxRef.current) { try { ctxRef.current.close(); } catch {} ctxRef.current = null; }
    setLevel(0);
  }, []);

  useEffect(() => {
    if (!stream) { stop(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.7;
    src.connect(analyser);
    ctxRef.current = ctx;
    srcRef.current = src;
    analyserRef.current = analyser;
    const buf = new Uint8Array(analyser.fftSize);
    const tick = () => {
      analyser.getByteTimeDomainData(buf);
      // RMS around 128 midpoint
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / buf.length);
      // Scale up (voice usually 0.02-0.15) so meter feels responsive
      setLevel(Math.min(1, rms * 4));
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return stop;
  }, [stream, stop]);

  return level;
}
