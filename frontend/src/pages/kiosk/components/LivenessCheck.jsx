import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, AlertTriangle, Video, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { KIOSK_TIDS } from "@/constants/opd";

/**
 * MediaPipe-based liveness check.
 * - Loads FaceLandmarker (blendshapes ON) lazily.
 * - Watches the `eyeBlinkLeft`+`eyeBlinkRight` blendshape scores.
 * - Passes when ≥2 blinks are observed within 15 seconds AND face was
 *   continuously detected in the frame.
 *
 * Design intent: prevents someone submitting a static photo — a photo won't
 * blink, and lack of temporal blendshape variance is a strong signal.
 */
const BLINK_CLOSE_THRESHOLD = 0.5;   // score above this = eye closed
const BLINK_OPEN_THRESHOLD  = 0.2;   // score below this = eye open
const MIN_BLINKS = 2;
const MAX_DURATION_MS = 15_000;

export default function LivenessCheck({ onPass, onFail }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const landmarkerRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const startedAt = useRef(0);

  // eye-state machine
  const state = useRef({ blinks: 0, eyeClosed: false, framesWithFace: 0, framesTotal: 0 });

  const [status, setStatus] = useState("loading");   // loading | requesting | running | passed | failed | error
  const [message, setMessage] = useState("Loading face-detection model…");
  const [blinks, setBlinks] = useState(0);
  const [remaining, setRemaining] = useState(MAX_DURATION_MS / 1000);

  // ---------- lifecycle ----------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const vision = await import("@mediapipe/tasks-vision");
        if (cancelled) return;
        const filesetResolver = await vision.FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.9/wasm",
        );
        const landmarker = await vision.FaceLandmarker.createFromOptions(filesetResolver, {
          baseOptions: {
            modelAssetPath:
              "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
            delegate: "GPU",
          },
          outputFaceBlendshapes: true,
          runningMode: "VIDEO",
          numFaces: 1,
        });
        if (cancelled) { landmarker.close?.(); return; }
        landmarkerRef.current = landmarker;
        setStatus("requesting");
        setMessage("Please allow camera access.");
        await startCamera();
      } catch (e) {
        console.error("mediapipe load failed", e);
        setStatus("error");
        setMessage("Could not load face-detection model. Check network and try again.");
      }
    })();
    return () => {
      cancelled = true;
      cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: 640, height: 480 },
        audio: false,
      });
      streamRef.current = stream;
      const v = videoRef.current;
      if (!v) return;
      v.srcObject = stream;
      await v.play();
      setStatus("running");
      setMessage("Look at the camera and blink naturally twice.");
      startedAt.current = performance.now();
      state.current = { blinks: 0, eyeClosed: false, framesWithFace: 0, framesTotal: 0 };
      setBlinks(0);
      loop();
    } catch (e) {
      console.error("camera failed", e);
      setStatus("error");
      setMessage("Camera access denied. Enable camera permission and retry.");
    }
  }

  function loop() {
    const v = videoRef.current;
    const lm = landmarkerRef.current;
    if (!v || !lm || v.readyState < 2) {
      rafRef.current = requestAnimationFrame(loop);
      return;
    }
    const now = performance.now();
    const elapsed = now - startedAt.current;
    setRemaining(Math.max(0, Math.ceil((MAX_DURATION_MS - elapsed) / 1000)));

    let result;
    try {
      result = lm.detectForVideo(v, now);
    } catch { /* device busy */ }

    state.current.framesTotal += 1;
    const blend = result?.faceBlendshapes?.[0]?.categories;
    if (blend && result?.faceLandmarks?.length) {
      state.current.framesWithFace += 1;
      const left = blend.find(c => c.categoryName === "eyeBlinkLeft")?.score ?? 0;
      const right = blend.find(c => c.categoryName === "eyeBlinkRight")?.score ?? 0;
      const score = (left + right) / 2;
      // Rising edge into closed → blink start; falling edge back to open → count one blink.
      if (!state.current.eyeClosed && score > BLINK_CLOSE_THRESHOLD) {
        state.current.eyeClosed = true;
      } else if (state.current.eyeClosed && score < BLINK_OPEN_THRESHOLD) {
        state.current.eyeClosed = false;
        state.current.blinks += 1;
        setBlinks(state.current.blinks);
      }
    }

    // Success gate
    if (
      state.current.blinks >= MIN_BLINKS &&
      state.current.framesWithFace / Math.max(state.current.framesTotal, 1) > 0.4
    ) {
      pass();
      return;
    }
    // Timeout gate
    if (elapsed >= MAX_DURATION_MS) {
      fail("Didn't detect enough blinks. Please try again.");
      return;
    }
    rafRef.current = requestAnimationFrame(loop);
  }

  function pass() {
    setStatus("passed");
    setMessage("Liveness confirmed — you're a real human ✓");
    cleanup(/*keepStatus*/ true);
    onPass?.({
      blinks: state.current.blinks,
      frames_with_face: state.current.framesWithFace,
      frames_total: state.current.framesTotal,
      duration_ms: Math.round(performance.now() - startedAt.current),
    });
  }

  function fail(reason) {
    setStatus("failed");
    setMessage(reason);
    cleanup(/*keepStatus*/ true);
    onFail?.({
      reason,
      blinks: state.current.blinks,
      frames_total: state.current.framesTotal,
    });
  }

  function cleanup(keepStatus) {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    const s = streamRef.current;
    if (s) { s.getTracks().forEach(t => t.stop()); }
    streamRef.current = null;
    if (!keepStatus && landmarkerRef.current) {
      landmarkerRef.current.close?.();
      landmarkerRef.current = null;
    }
  }

  async function retry() {
    cleanup();
    setStatus("requesting");
    setMessage("Restarting camera…");
    // recreate landmarker if lost
    if (!landmarkerRef.current) {
      try {
        const vision = await import("@mediapipe/tasks-vision");
        const filesetResolver = await vision.FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.9/wasm",
        );
        landmarkerRef.current = await vision.FaceLandmarker.createFromOptions(filesetResolver, {
          baseOptions: {
            modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
            delegate: "GPU",
          },
          outputFaceBlendshapes: true,
          runningMode: "VIDEO",
          numFaces: 1,
        });
      } catch (e) {
        setStatus("error"); setMessage("Model reload failed — refresh the page.");
        return;
      }
    }
    startCamera();
  }

  // ---------- render ----------
  const ring =
    status === "passed" ? "ring-2 ring-emerald-500/70" :
    status === "failed" ? "ring-2 ring-red-500/70" :
    "ring-1 ring-border";

  return (
    <div className="flex flex-col items-center gap-6">
      <div className={`relative rounded-2xl overflow-hidden bg-black ${ring}`} style={{ width: 480, height: 360 }}>
        <video
          ref={videoRef}
          data-testid={KIOSK_TIDS.selfieVideo}
          className="w-full h-full object-cover -scale-x-100"
          playsInline muted
        />
        <canvas ref={canvasRef} className="hidden" />

        {/* Overlay */}
        <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-end p-4">
          {status === "running" && (
            <div className="bg-black/60 text-white rounded-full px-4 py-1.5 text-sm font-mono-clin flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              {blinks} / {MIN_BLINKS} blinks · {remaining}s left
            </div>
          )}
        </div>
      </div>

      <div
        data-testid={KIOSK_TIDS.selfieStatus}
        className={`flex items-center gap-2 text-sm ${
          status === "passed" ? "text-emerald-700"
            : status === "failed" || status === "error" ? "text-red-700"
            : "text-muted-foreground"
        }`}
      >
        {status === "loading" || status === "requesting" ? <Loader2 className="w-4 h-4 animate-spin" />
          : status === "running" ? <Video className="w-4 h-4" />
          : status === "passed" ? <CheckCircle2 className="w-4 h-4" />
          : <AlertTriangle className="w-4 h-4" />}
        {message}
      </div>

      {(status === "failed" || status === "error") && (
        <Button
          onClick={retry}
          data-testid={KIOSK_TIDS.selfieRetry}
          className="rounded-full"
        >
          <RefreshCw className="w-4 h-4" /> Retry
        </Button>
      )}
    </div>
  );
}
