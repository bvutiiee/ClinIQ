import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { FileText, Loader2, ArrowLeft, Users, Clock, Download, Brain } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { generateReport, getSession, reportPdfUrl } from "@/lib/api";
import { speakerTheme, langName } from "@/lib/speakerTheme";
import SpeakerRoster from "@/components/SpeakerRoster";
import TranscriptStream from "@/components/TranscriptStream";
import VoiceLibrary from "@/components/VoiceLibrary";
import SharePatientLinkDialog from "@/components/SharePatientLinkDialog";
import { SESSION_TIDS } from "@/constants/testIds";

export default function SessionDetail() {
  const { id } = useParams();
  const [session, setSession] = useState(null);
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [libRefresh, setLibRefresh] = useState(0);

  useEffect(() => {
    getSession(id).then(setSession).catch(() => toast.error("Session not found"));
  }, [id]);

  async function handleReport() {
    setBusy(true);
    try {
      const r = await generateReport(id);
      setReport(r);
      toast.success("Report generated");
    } catch (e) {
      toast.error("Report failed", { description: e?.message });
    } finally {
      setBusy(false);
    }
  }

  function onSpeakerRename(spId, newLabel) {
    setSession((s) => {
      if (!s) return s;
      return {
        ...s,
        speakers: s.speakers.map((sp) => sp.speaker_id === spId ? { ...sp, label: newLabel } : sp),
        segments: s.segments.map((seg) => seg.speaker_id === spId ? { ...seg, speaker_label: newLabel } : seg),
      };
    });
  }

  if (!session) {
    return (
      <div className="max-w-[1400px] mx-auto px-6 py-16 text-center">
        <Loader2 className="w-5 h-5 mx-auto animate-spin text-muted-foreground" />
      </div>
    );
  }

  const speakers = session.speakers || [];
  return (
    <div className="max-w-[1400px] mx-auto px-6 py-8">
      <div className="flex items-start gap-4 mb-6">
        <Link to="/sessions" className="mt-2 text-muted-foreground hover:text-primary transition-colors">
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight">
            {session.title || "Consultation"}
          </h1>
          <div className="text-xs font-mono-clin text-muted-foreground mt-1">
            {session.patient_name && <>Patient · {session.patient_name} · </>}
            {new Date(session.created_at).toLocaleString()} · status {session.status}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button
            onClick={handleReport}
            disabled={busy}
            data-testid={SESSION_TIDS.generateReportBtn}
            className="rounded-full"
          >
            <FileText className="w-4 h-4" />
            {busy ? "Generating…" : (report ? "Regenerate Report" : "Generate Report")}
          </Button>
          <a
            href={reportPdfUrl(id)}
            target="_blank"
            rel="noopener noreferrer"
            data-testid={SESSION_TIDS.downloadPdfBtn}
          >
            <Button variant="outline" className="rounded-full">
              <Download className="w-4 h-4" /> PDF
            </Button>
          </a>
          <Link to={`/sessions/${id}/summary`}>
            <Button className="rounded-full">
              <Brain className="w-4 h-4" /> Medical Summary
            </Button>
          </Link>
          <SharePatientLinkDialog
            sessionId={id}
            patientId={session.patient_id}
            testIdSuffix="session-detail"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6">
        <div>
          <TranscriptStream segments={session.segments || []} speakers={speakers} live={false} />

          {report && (
            <div
              data-testid={SESSION_TIDS.reportPanel}
              className="mt-6 rounded-xl border border-border bg-card"
            >
              <div className="px-5 py-4 border-b border-border flex items-center gap-2">
                <FileText className="w-4 h-4" />
                <span className="font-display font-bold text-sm">Visit Report</span>
                <span className="ml-auto text-[10px] font-mono-clin text-muted-foreground uppercase tracking-widest">
                  {report.segment_count} segments · {Object.keys(report.languages_detected || {}).length} lang
                </span>
              </div>
              <div className="p-5 space-y-6">
                {/* Timeline of speaker-join events */}
                {report.timeline?.length > 0 && (
                  <div>
                    <div className="text-[11px] font-mono-clin uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Speaker Timeline
                    </div>
                    <ol className="space-y-1.5 border-l-2 border-border pl-4">
                      {report.timeline.map((ev, i) => (
                        <li key={i} className="text-sm">
                          <span className="text-xs font-mono-clin text-muted-foreground">
                            #{ev.seq} · {new Date(ev.at).toLocaleTimeString()}
                          </span>
                          <span className="ml-2">
                            <b style={{ color: speakerTheme(ev.speaker_id).text }}>{ev.label}</b>
                            <span className="text-muted-foreground"> joined the conversation.</span>
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                {/* Languages */}
                {Object.keys(report.languages_detected || {}).length > 0 && (
                  <div>
                    <div className="text-[11px] font-mono-clin uppercase tracking-widest text-muted-foreground mb-2">
                      Languages Detected
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {Object.entries(report.languages_detected).map(([code, count]) => (
                        <span
                          key={code}
                          className="text-[10px] font-mono-clin uppercase tracking-widest border border-border rounded-full px-2 py-0.5"
                        >
                          {langName(code)} · {count}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Grouped per speaker */}
                <div>
                  <div className="text-[11px] font-mono-clin uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1">
                    <Users className="w-3 h-3" /> Grouped by Speaker
                  </div>
                  <div className="space-y-4">
                    {report.grouped_transcript.map((g) => {
                      const th = speakerTheme(g.speaker_id);
                      return (
                        <div key={g.speaker_id} className="rounded-md border border-border overflow-hidden">
                          <div
                            className="px-3 py-2 text-xs font-semibold"
                            style={{ background: th.soft, color: th.text }}
                          >
                            {g.label || g.speaker_id}
                            <span className="ml-2 text-[10px] font-mono-clin opacity-70">
                              {g.utterances.length} utterance(s)
                            </span>
                          </div>
                          <div className="p-3 space-y-1.5 text-sm">
                            {g.utterances.map((u, i) => (
                              <div key={i} className="leading-snug">
                                <span className="text-[10px] font-mono-clin text-muted-foreground mr-2">#{u.seq}</span>
                                {u.text}
                                {u.overlap && <span className="ml-2 text-[hsl(10_45%_40%)] text-[10px] font-mono-clin uppercase">overlap</span>}
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="space-y-4">
          <SpeakerRoster
            sessionId={id}
            speakers={speakers}
            onUpdate={onSpeakerRename}
            onSaved={() => setLibRefresh((n) => n + 1)}
          />
          <VoiceLibrary refreshKey={libRefresh} />
        </div>
      </div>
    </div>
  );
}
