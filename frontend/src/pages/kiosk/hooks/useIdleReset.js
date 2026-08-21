import { useEffect, useRef, useState } from "react";

/**
 * Kiosk-mode idle reset hook.
 * Fires `onIdle` after `timeoutMs` of no user activity (mouse/keyboard/touch).
 * Also returns `secondsLeft` so the UI can show a countdown warning.
 */
export function useIdleReset({ timeoutMs = 60_000, warnAt = 15_000, onIdle }) {
  const [secondsLeft, setSecondsLeft] = useState(Math.ceil(timeoutMs / 1000));
  const lastActivity = useRef(Date.now());
  const cb = useRef(onIdle);
  cb.current = onIdle;

  useEffect(() => {
    const bump = () => { lastActivity.current = Date.now(); };
    const evts = ["mousedown", "mousemove", "keydown", "touchstart", "wheel"];
    evts.forEach(e => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(() => {
      const elapsed = Date.now() - lastActivity.current;
      const left = Math.max(0, Math.ceil((timeoutMs - elapsed) / 1000));
      setSecondsLeft(left);
      if (elapsed >= timeoutMs) {
        try { cb.current?.(); } catch { /* noop */ }
        lastActivity.current = Date.now();
      }
    }, 500);
    return () => {
      clearInterval(t);
      evts.forEach(e => window.removeEventListener(e, bump));
    };
  }, [timeoutMs]);

  return { secondsLeft, showWarning: secondsLeft * 1000 <= warnAt };
}
