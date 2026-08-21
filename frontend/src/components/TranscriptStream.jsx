import { useEffect, useRef } from "react";
import { AlertTriangle } from "lucide-react";
import { speakerTheme, langName } from "@/lib/speakerTheme";
import { SESSION_TIDS } from "@/constants/testIds";

export default function TranscriptStream({ segments, speakers, live }) {
  const scrollRef = useRef(null);
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [segments.length]);

  const labelById = Object.fromEntries((speakers || []).map((s) => [s.speaker_id, s.label]));

  return (
    <div
      data-testid={SESSION_TIDS.transcriptList}
      ref={scrollRef}
      className="rounded-xl border border-border bg-card overflow-y-auto"
      style={{ maxHeight: "62vh", minHeight: "62vh" }}
    >
      <div className="sticky top-0 z-10 bg-card border-b border-border px-4 py-3 flex items-center gap-2">
        <span className="font-display font-bold text-sm">Live Transcript</span>
        {live && (
          <span className="flex items-center gap-1.5 ml-2">
            <span className="rec-dot" />
            <span className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground">
              recording
            </span>
          </span>
        )}
        <span className="ml-auto text-[10px] font-mono-clin text-muted-foreground uppercase tracking-widest">
          {segments.length} segments
        </span>
      </div>

      <div className="p-5 space-y-3">
        {segments.length === 0 && (
          <div className="text-sm text-muted-foreground text-center py-16">
            {live ? "Listening… speak to begin." : "No transcript yet."}
          </div>
        )}
        {segments.map((seg) => (
          <Bubble
            key={seg.id || `${seg.seq}-${seg.speaker_id}`}
            seg={seg}
            label={labelById[seg.speaker_id] || seg.speaker_label}
          />
        ))}
      </div>
    </div>
  );
}

function Bubble({ seg, label }) {
  const theme = speakerTheme(seg.speaker_id);
  const lang = langName(seg.language);
  return (
    <div className="flex items-start gap-3 bubble-in" data-testid={SESSION_TIDS.transcriptBubble}>
      <span
        className="mt-2 w-2 h-2 rounded-full flex-shrink-0"
        style={{ background: theme.ring }}
      />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 text-[11px] font-semibold" style={{ color: theme.text }}>
          {label || seg.speaker_id}
          {lang && (
            <span
              data-testid={SESSION_TIDS.languageBadge}
              className="text-[9px] font-mono-clin uppercase tracking-widest border border-border rounded-full px-1.5 py-[1px] text-muted-foreground"
            >
              {lang}
            </span>
          )}
          {seg.overlap && (
            <span
              data-testid={SESSION_TIDS.overlapFlag}
              className="text-[9px] font-mono-clin uppercase tracking-widest text-[hsl(10_45%_40%)] flex items-center gap-1"
            >
              <AlertTriangle className="w-3 h-3" /> overlap detected
            </span>
          )}
          <span className="ml-auto text-[9px] font-mono-clin text-muted-foreground">
            #{seg.seq} · sim {(seg.similarity || 0).toFixed(2)}
          </span>
        </div>
        <div
          className="mt-1 inline-block rounded-md px-3 py-2 text-sm leading-snug border"
          style={{
            background: theme.soft,
            color: theme.text,
            borderColor: seg.overlap ? "hsl(10 45% 56%)" : "transparent",
          }}
        >
          {seg.text}
        </div>
      </div>
    </div>
  );
}
