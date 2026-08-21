import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Mic, Square, StopCircle, Loader2, UserPlus, Languages } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { endSession, getSession, uploadChunk } from "@/lib/api";
import { useChunkedRecorder } from "@/hooks/useChunkedRecorder";
import { useMicLevel } from "@/hooks/useMicLevel";
import SpeakerRoster from "@/components/SpeakerRoster";
import TranscriptStream from "@/components/TranscriptStream";
import VoiceLibrary from "@/components/VoiceLibrary";
import { SESSION_TIDS } from "@/constants/testIds";

const LANG_HINTS = [
  { code: "", label: "Auto-detect (any language)" },
  { code: "en", label: "English" },
  { code: "hi", label: "Hindi" },
  { code: "ta", label: "Tamil" },
  { code: "te", label: "Telugu" },
  { code: "bn", label: "Bengali" },
  { code: "mr", label: "Marathi" },
  { code: "ml", label: "Malayalam" },
  { code: "kn", label: "Kannada" },
  { code: "gu", label: "Gujarati" },
  { code: "pa", label: "Punjabi" },
  { code: "ur", label: "Urdu" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "ar", label: "Arabic" },
  { code: "zh", label: "Chinese" },
];

function segKey(s) { return `${s.seq}-${s.sub_seq ?? 0}-${s.speaker_id}`; }

export default function LiveSession() {
  const { id } = useParams();
  const nav = useNavigate();
  const [session, setSession] = useState(null);
  const [segments, setSegments] = useState([]);
  const [speakers, setSpeakers] = useState([]);
  const [inFlight, setInFlight] = useState(0);
  const [busyEnd, setBusyEnd] = useState(false);
  const [langHint, setLangHint] = useState("auto");
  const [libRefresh, setLibRefresh] = useState(0);
  const knownIdsRef = useRef(new Set());
  const langRef = useRef("auto");
  langRef.current = langHint;

  useEffect(() => {
    let alive = true;
    getSession(id).then((s) => {
      if (!alive) return;
      setSession(s);
      const segs = (s.segments || []).slice().sort(
        (a, b) => (a.seq - b.seq) || ((a.sub_seq || 0) - (b.sub_seq || 0))
      );
      setSegments(segs);
      setSpeakers(s.speakers || []);
      (s.speakers || []).forEach((sp) => knownIdsRef.current.add(sp.speaker_id));
    }).catch(() => toast.error("Session not found"));
    return () => { alive = false; };
  }, [id]);

  const onChunk = useCallback(async (blob, seq) => {
    setInFlight((n) => n + 1);
    try {
      const hint = langRef.current && langRef.current !== "auto" ? langRef.current : null;
      const res = await uploadChunk(id, blob, seq, hint);
      const newSegs = res?.segments || (res?.segment ? [res.segment] : []);
      if (newSegs.length) {
        setSegments((prev) => {
          const next = [...prev, ...newSegs];
          next.sort((a, b) => (a.seq - b.seq) || ((a.sub_seq || 0) - (b.sub_seq || 0)));
          return next;
        });
      }
      if (res?.speakers) {
        setSpeakers(res.speakers);
        for (const sp of res.speakers) {
          if (!knownIdsRef.current.has(sp.speaker_id)) {
            knownIdsRef.current.add(sp.speaker_id);
            if (knownIdsRef.current.size > 1) {
              toast(`New speaker joined — ${sp.label}`, {
                icon: <UserPlus className="w-4 h-4 text-[hsl(10_45%_56%)]" />,
                description: `Auto-assigned ${sp.speaker_id}. You can rename this speaker any time.`,
              });
            }
          }
        }
      }
    } catch (e) {
      const msg = e?.response?.data?.detail || e?.message || "chunk upload failed";
      console.error("chunk error", e);
      toast.error("Chunk failed", { description: String(msg).slice(0, 200) });
    } finally {
      setInFlight((n) => n - 1);
    }
  }, [id]);

  const rec = useChunkedRecorder({ chunkMs: 4000, onChunk });
  const micLevel = useMicLevel(rec.stream);

  useEffect(() => {
    if (rec.error) toast.error("Mic error", { description: rec.error });
  }, [rec.error]);

  async function handleEnd() {
    setBusyEnd(true);
    try {
      rec.stop();
      await endSession(id);
      toast.success("Session ended");
      nav(`/sessions/${id}`);
    } catch (e) {
      toast.error("Failed to end session", { description: e?.message });
    } finally {
      setBusyEnd(false);
    }
  }

  function handleSpeakerRename(spId, newLabel) {
    setSpeakers((prev) => prev.map((sp) => sp.speaker_id === spId ? { ...sp, label: newLabel } : sp));
    setSegments((prev) => prev.map((seg) => seg.speaker_id === spId ? { ...seg, speaker_label: newLabel } : seg));
  }

  if (!session) {
    return (
      <div className="max-w-[1400px] mx-auto px-6 py-16 text-center">
        <Loader2 className="w-5 h-5 mx-auto animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="max-w-[1400px] mx-auto px-6 py-8">
      <div className="flex items-start gap-4 mb-6 flex-wrap">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight">
            {session.title || "Consultation"}
          </h1>
          <div className="text-xs font-mono-clin text-muted-foreground mt-1">
            {session.patient_name && <>Patient · {session.patient_name} · </>}
            session {id.slice(0, 8)} · {new Date(session.created_at).toLocaleString()}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-border bg-card">
            <Languages className="w-3.5 h-3.5 text-muted-foreground" />
            <Select value={langHint} onValueChange={setLangHint}>
              <SelectTrigger
                data-testid={SESSION_TIDS.languageHintSelect}
                className="h-7 w-44 border-0 shadow-none px-1 focus:ring-0 text-xs"
              >
                <SelectValue placeholder="Auto-detect" />
              </SelectTrigger>
              <SelectContent>
                {LANG_HINTS.map((l) => (
                  <SelectItem key={l.code || "auto"} value={l.code || "auto"} className="text-xs">
                    {l.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {rec.isRecording ? (
            <Button variant="outline" onClick={rec.stop} data-testid={SESSION_TIDS.recorderStop} className="rounded-full">
              <Square className="w-4 h-4" /> Pause Mic
            </Button>
          ) : (
            <Button onClick={rec.start} data-testid={SESSION_TIDS.recorderStart} className="rounded-full">
              <Mic className="w-4 h-4" /> Start Mic
            </Button>
          )}
          <Button variant="destructive" onClick={handleEnd} disabled={busyEnd} data-testid={SESSION_TIDS.endSessionBtn} className="rounded-full">
            <StopCircle className="w-4 h-4" /> End Session
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
        <div>
          <TranscriptStream segments={segments} speakers={speakers} live={rec.isRecording} />
          <div className="mt-3 flex items-center gap-3 text-[11px] font-mono-clin text-muted-foreground">
            {rec.isRecording ? (
              <>
                <MicLevelMeter level={micLevel} />
                <span className="ml-1">capturing 4-sec chunks · in-flight {inFlight}</span>
              </>
            ) : <span>mic paused</span>}
          </div>
        </div>

        <div className="space-y-4">
          <SpeakerRoster
            sessionId={id}
            speakers={speakers}
            onUpdate={handleSpeakerRename}
            onSaved={() => setLibRefresh((n) => n + 1)}
          />
          <VoiceLibrary refreshKey={libRefresh} />
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="font-display font-bold text-sm">How it works</div>
            <ul className="mt-2 text-xs text-muted-foreground space-y-1.5 leading-relaxed">
              <li>· <b>Sub-window diarization</b>: each chunk is analyzed in 1.6s windows → multiple speakers per chunk.</li>
              <li>· First voice → <b>Doctor</b>, second unique → <b>Patient</b>, next → <b>Speaker N</b>.</li>
              <li>· A new voice with sim ≤ 0.55 vs all known → new speaker allocated <em>atomically</em> (race-safe).</li>
              <li>· Words are aligned to speaker sub-segments via Whisper timestamps.</li>
              <li>· Overlap flag when two centroids match closely.</li>
              <li>· Tap the bookmark on a speaker to save that voice to your <b>Voice Library</b> for future sessions.</li>
              <li>· Works with any language Whisper supports (Hindi, Tamil, Telugu, Bengali… 99 total).</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

function MicLevelMeter({ level }) {
  // Render 16 vertical bars driven by `level` (0..1) with a mid-band de-emphasis.
  const bars = 16;
  const items = [];
  for (let i = 0; i < bars; i++) {
    const threshold = (i + 1) / bars;
    const active = level >= threshold - 0.03;
    // Color: green → amber → red as we go up
    let color = "hsl(163 38% 18%)";
    if (i >= 11) color = "hsl(10 65% 48%)";
    else if (i >= 8) color = "hsl(35 65% 45%)";
    items.push(
      <span
        key={i}
        style={{
          display: "inline-block",
          width: 3,
          height: 4 + i * 1.3,
          marginRight: 2,
          background: active ? color : "hsl(40 15% 88%)",
          borderRadius: 2,
          transition: "background-color 60ms linear",
        }}
      />,
    );
  }
  return (
    <span data-testid={SESSION_TIDS.micLevelMeter} className="inline-flex items-end" title="mic level">
      {items}
    </span>
  );
}
