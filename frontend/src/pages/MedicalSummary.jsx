import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft, Brain, CheckCircle2, Circle, AlertTriangle, HelpCircle,
  HeartPulse, ClipboardList, Pill, CalendarClock, Globe, Sparkles,
  Loader2, FileText, Download, ListTree, Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import SharePatientLinkDialog from "@/components/SharePatientLinkDialog";
import {
  draftPrescriptionFromSession, extractEntities, getSessionSummary, reportPdfUrl,
} from "@/lib/api";
import { speakerTheme, langName } from "@/lib/speakerTheme";
import { SESSION_TIDS } from "@/constants/testIds";

const RISK_COLOR = {
  Low:    { bg: "hsl(163 30% 92%)", fg: "hsl(163 38% 18%)" },
  Medium: { bg: "hsl(35 65% 92%)",  fg: "hsl(30 55% 28%)" },
  High:   { bg: "hsl(10 45% 92%)",  fg: "hsl(10 55% 32%)" },
};
const LANG_BAR_COLORS = [
  "hsl(163 38% 45%)", "hsl(35 65% 55%)", "hsl(200 40% 50%)",
  "hsl(270 30% 55%)", "hsl(10 45% 56%)", "hsl(85 30% 40%)",
];

export default function MedicalSummary() {
  const { id } = useParams();
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [busyExtract, setBusyExtract] = useState(false);
  const [busyRx, setBusyRx] = useState(false);
  const [tab, setTab] = useState("clinical");

  async function load() {
    try {
      const d = await getSessionSummary(id);
      setData(d);
    } catch (e) {
      toast.error("Failed to load summary", { description: e?.message });
    }
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [id]);

  async function runExtract() {
    setBusyExtract(true);
    try {
      await extractEntities(id);
      await load();
      toast.success("Clinical entities extracted");
    } catch (e) {
      toast.error("Extraction failed", { description: e?.response?.data?.detail || e?.message });
    } finally {
      setBusyExtract(false);
    }
  }

  async function createRxDraft() {
    setBusyRx(true);
    try {
      const rx = await draftPrescriptionFromSession(id);
      toast.success("Prescription draft created");
      nav(`/prescriptions/${rx.id}`);
    } catch (e) {
      toast.error("Draft failed", { description: e?.response?.data?.detail || e?.message });
    } finally {
      setBusyRx(false);
    }
  }

  const session = data?.session;
  const segments = data?.segments || [];
  const clinical = data?.clinical || {};
  const langMix = data?.language_mix || [];
  const patientId = useMemo(() => (session?.id ? `PID-${session.id.slice(0, 8).toUpperCase()}` : ""), [session?.id]);

  if (!data) {
    return (
      <div className="max-w-[1600px] mx-auto px-6 py-16 text-center">
        <Loader2 className="w-5 h-5 mx-auto animate-spin text-muted-foreground" />
      </div>
    );
  }

  const compliance = Number.isFinite(clinical.compliance_score) ? clinical.compliance_score : null;
  const risk = clinical.risk_level || "Low";
  const langLabel = langMix.length === 0 ? "—" :
    langMix.length === 1 ? langName(langMix[0].code) :
    `${langName(langMix[0].code)} / ${langName(langMix[1].code)}`;

  return (
    <div data-testid={SESSION_TIDS.summaryView} className="max-w-[1600px] mx-auto px-6 py-8">
      {/* Header */}
      <div className="flex items-start gap-4 mb-4 flex-wrap">
        <Link to="/sessions" className="mt-2 text-muted-foreground hover:text-primary transition-colors">
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight leading-tight">
            Medical Summary
          </h1>
          <div className="text-xs font-mono-clin text-muted-foreground mt-1 flex items-center gap-2 flex-wrap">
            <span className="text-sm text-foreground font-semibold">{session.patient_name || "Unknown patient"}</span>
            <span>· ID: {patientId}</span>
            <span>· {new Date(session.created_at).toLocaleDateString()}</span>
            <span className="px-2 py-0.5 rounded-full bg-[hsl(163_30%_92%)] text-[hsl(163_38%_18%)] font-semibold text-[10px] uppercase tracking-widest">
              {session.status}
            </span>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2 flex-wrap">
          <Link to={`/sessions/${id}`}>
            <Button variant="outline" className="rounded-full h-9" size="sm">
              <ListTree className="w-4 h-4" /> Transcript
            </Button>
          </Link>
          <a href={reportPdfUrl(id)} target="_blank" rel="noopener noreferrer">
            <Button variant="outline" className="rounded-full h-9" size="sm">
              <FileText className="w-4 h-4" /> PDF Report
            </Button>
          </a>
          <Button
            onClick={runExtract}
            disabled={busyExtract}
            data-testid={SESSION_TIDS.extractEntitiesBtn}
            className="rounded-full h-9"
            size="sm"
          >
            <Brain className="w-4 h-4" />
            {busyExtract ? "Extracting…" : clinical.extracted_at ? "Regenerate" : "Extract Entities"}
          </Button>
          <SharePatientLinkDialog
            sessionId={id}
            patientId={session?.patient_id}
            testIdSuffix="medical-summary"
          />
        </div>
      </div>

      {/* Tabs */}
      <Tabs value={tab} onValueChange={setTab} className="mb-4">
        <TabsList className="bg-card border border-border rounded-md h-10 p-0.5">
          <TabsTrigger value="clinical" className="rounded-sm data-[state=active]:bg-[hsl(163_30%_92%)] data-[state=active]:text-[hsl(163_38%_18%)] h-9 px-4">
            <FileText className="w-3.5 h-3.5 mr-1.5" /> Clinical OS
          </TabsTrigger>
          <TabsTrigger value="compliance" className="rounded-sm data-[state=active]:bg-[hsl(163_30%_92%)] data-[state=active]:text-[hsl(163_38%_18%)] h-9 px-4">
            <HeartPulse className="w-3.5 h-3.5 mr-1.5" /> Patient Compliance OS
          </TabsTrigger>
        </TabsList>

        {/* Patient meta strip */}
        <div className="rounded-xl border border-border bg-card mt-4 px-5 py-4 flex items-center gap-6 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold" style={{ background: "hsl(163 38% 18%)", color: "white" }}>
              {(session.patient_name || "?").slice(0, 1).toUpperCase()}
            </div>
            <div>
              <div className="font-display font-bold text-base leading-tight">{session.patient_name || "Unknown"}</div>
              <div className="text-[11px] font-mono-clin text-muted-foreground">
                {patientId} · {new Date(session.created_at).toLocaleDateString()}
              </div>
            </div>
          </div>
          <MetaCell label="Compliance Score" value={compliance !== null ? `${compliance}%` : "—"}
                    accent={compliance >= 70 ? "hsl(163 38% 18%)" : "hsl(35 65% 45%)"} />
          <MetaCell label="Risk Level" value={risk} accent={RISK_COLOR[risk].fg} />
          <MetaCell label="Languages" value={langLabel} />
          <MetaCell label="Allergies" value={(clinical.allergies || []).length ? (clinical.allergies || []).join(", ") : "None"}
                    accent={(clinical.allergies || []).length ? "hsl(10 55% 32%)" : undefined} />
        </div>

        <TabsContent value="clinical" className="mt-4">
          <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-4">
            <div className="space-y-4">
              <ClinicalCopilot clinical={clinical} onExtract={runExtract} busyExtract={busyExtract} />
              <ClinicalActionsConsole clinical={clinical} onCreateRx={createRxDraft} busyRx={busyRx} />
            </div>
            <div className="space-y-4">
              <LiveConversationTimeline segments={segments} speakers={session.speakers || []} />
              <MultilingualConsole langMix={langMix} segments={segments} />
            </div>
          </div>
        </TabsContent>

        <TabsContent value="compliance" className="mt-4">
          <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
            <div className="font-display font-bold text-base text-foreground mb-2">Patient Compliance OS</div>
            <p>Compliance analytics view — coming soon. For now, the compliance score above reflects the AI Copilot's assessment of history-taking completeness for this consultation.</p>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function MetaCell({ label, value, accent }) {
  return (
    <div className="min-w-[130px]">
      <div className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-base font-display font-bold" style={{ color: accent || undefined }}>
        {value}
      </div>
    </div>
  );
}

function ClinicalCopilot({ clinical, onExtract, busyExtract }) {
  const symptoms = clinical.symptoms || [];
  const concerns = clinical.potential_concerns || [];
  const questions = clinical.recommended_questions || [];
  const missing = clinical.missing_parameters || [];
  const hasData = !!clinical.extracted_at;

  return (
    <div data-testid={SESSION_TIDS.clinicalCopilot} className="rounded-xl border border-border bg-card">
      <div className="px-5 py-4 flex items-center gap-3 border-b border-border">
        <span className="w-7 h-7 rounded-full flex items-center justify-center" style={{ background: "hsl(270 40% 96%)" }}>
          <Brain className="w-4 h-4" style={{ color: "hsl(270 40% 40%)" }} />
        </span>
        <div>
          <div className="font-display text-lg font-extrabold tracking-tight" style={{ color: "hsl(270 40% 40%)" }}>
            AI Clinical Copilot
          </div>
        </div>
        <span className="ml-auto text-[10px] font-mono-clin uppercase tracking-widest px-2 py-1 rounded-full"
              style={{ background: hasData ? "hsl(270 40% 96%)" : "hsl(40 15% 92%)", color: hasData ? "hsl(270 40% 40%)" : "hsl(163 20% 40%)" }}>
          {hasData ? "Active Assistant" : "Not yet extracted"}
        </span>
      </div>
      <div className="p-5 space-y-6">
        {/* Current AI understanding */}
        <Section title="Current AI Understanding" icon={CheckCircle2}>
          {symptoms.length === 0 ? (
            <div className="text-sm text-muted-foreground">
              {hasData ? "No symptoms detected by AI yet." : (
                <>
                  Click <b>Extract Entities</b> to have the AI Copilot analyze this consultation.
                  <div className="mt-3">
                    <Button size="sm" onClick={onExtract} disabled={busyExtract} className="rounded-full">
                      <Sparkles className="w-3.5 h-3.5" /> Run extraction
                    </Button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {symptoms.map((s, i) => (
                <div key={i} className="flex items-start gap-2 rounded-md border border-border px-3 py-2 bg-[hsl(163_30%_98%)]">
                  <CheckCircle2 className="w-4 h-4 mt-0.5 text-[hsl(163_38%_35%)] flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold flex items-center gap-1.5 flex-wrap">
                      {s.name}
                      <AttributionBadge attr={s.attributed_to} />
                    </div>
                    <div className="text-[11px] font-mono-clin text-muted-foreground">({s.onset || "not specified"})</div>
                    {s.attributed_to?.quote && (
                      <div className="text-[11px] italic text-muted-foreground mt-1 leading-snug">
                        "{s.attributed_to.quote}"
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>

        {concerns.length > 0 && (
          <Section title="Potential Concerns" icon={AlertTriangle} accent="hsl(35 65% 45%)">
            {concerns.map((c, i) => (
              <div key={i} className="rounded-md border p-3 mb-2 last:mb-0"
                   style={{ borderColor: "hsl(35 65% 80%)", background: "hsl(35 65% 97%)" }}>
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 mt-0.5 text-[hsl(35_65%_45%)] flex-shrink-0" />
                  <div className="flex-1">
                    <div className="text-sm font-semibold text-[hsl(30_55%_28%)] flex items-center gap-1.5 flex-wrap">
                      {c.title}
                      <AttributionBadge attr={c.attributed_to} />
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5 leading-snug">{c.detail}</div>
                    {c.attributed_to?.quote && (
                      <div className="text-[11px] italic text-muted-foreground mt-1 leading-snug">
                        "{c.attributed_to.quote}"
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </Section>
        )}

        {questions.length > 0 && (
          <Section title="Recommended Questions to Ask" icon={HelpCircle}>
            <div className="space-y-1.5">
              {questions.map((q, i) => (
                <label key={i} className="flex items-start gap-2 px-2 py-1.5 rounded-md hover:bg-[hsl(40_15%_96%)] transition-colors cursor-pointer">
                  <Circle className="w-3.5 h-3.5 mt-0.5 text-muted-foreground flex-shrink-0" />
                  <span className="text-sm">{q}</span>
                </label>
              ))}
            </div>
          </Section>
        )}

        {missing.length > 0 && (
          <div>
            <div className="text-[11px] font-mono-clin uppercase tracking-widest mb-2 text-[hsl(10_55%_32%)] flex items-center gap-1.5">
              <HeartPulse className="w-3.5 h-3.5" /> Missing Parameters
            </div>
            <div className="flex flex-wrap gap-2">
              {missing.map((m, i) => (
                <span key={i} className="text-[11px] font-mono-clin uppercase tracking-widest border rounded-full px-2 py-1 flex items-center gap-1"
                      style={{ borderColor: "hsl(10 45% 80%)", background: "hsl(10 45% 96%)", color: "hsl(10 55% 32%)" }}>
                  <Zap className="w-3 h-3" /> {m}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const ATTRIBUTION_STYLES = {
  patient:         { bg: "hsl(163 30% 92%)", fg: "hsl(163 38% 18%)", label: "reported by patient",       icon: "◉" },
  family:          { bg: "hsl(10 45% 94%)",  fg: "hsl(10 55% 30%)",  label: "reported by",                icon: "◐" },
  nurse:           { bg: "hsl(200 40% 93%)", fg: "hsl(200 45% 30%)", label: "noted by",                   icon: "✚" },
  staff:           { bg: "hsl(200 40% 93%)", fg: "hsl(200 45% 30%)", label: "noted by",                   icon: "✚" },
  doctor_observed: { bg: "hsl(35 65% 92%)",  fg: "hsl(30 55% 28%)",  label: "observed by doctor",          icon: "⊙" },
  translator:      { bg: "hsl(270 30% 93%)", fg: "hsl(270 40% 30%)", label: "via translator",              icon: "⇄" },
  unknown:         { bg: "hsl(30 15% 92%)",  fg: "hsl(220 10% 40%)", label: "source unclear",              icon: "?" },
};

/**
 * The single most defensible moat vs Nabla/Suki: every clinical fact
 * shows *who* said it. Safety-critical for pediatric, geriatric, psych
 * consults where family/nurse routinely speak on behalf of the patient.
 */
function AttributionBadge({ attr, compact = false, className = "" }) {
  if (!attr || !attr.role) return null;
  const style = ATTRIBUTION_STYLES[attr.role] || ATTRIBUTION_STYLES.unknown;
  const showLabel = attr.role === "family" || attr.role === "nurse" || attr.role === "staff" || attr.role === "translator";
  const text = showLabel ? `${style.label} ${attr.label}` : style.label;
  return (
    <span
      title={attr.quote || text}
      data-testid={`attribution-${attr.role}`}
      className={"inline-flex items-center gap-1 rounded-full font-mono-clin " + className}
      style={{
        background: style.bg,
        color: style.fg,
        border: `1px solid ${style.fg}22`,
        fontSize: compact ? 9 : 10,
        padding: compact ? "1px 6px" : "2px 8px",
        letterSpacing: "0.06em",
        textTransform: "uppercase",
        fontWeight: 600,
        lineHeight: 1.4,
      }}
    >
      <span aria-hidden="true">{style.icon}</span>
      {text}
    </span>
  );
}

function Section({ title, icon: Icon, accent, children }) {
  return (
    <div>
      <div className="text-[11px] font-mono-clin uppercase tracking-widest mb-2 flex items-center gap-1.5"
           style={{ color: accent || "hsl(270 40% 40%)" }}>
        <Icon className="w-3.5 h-3.5" /> {title}
      </div>
      {children}
    </div>
  );
}

function ClinicalActionsConsole({ clinical, onCreateRx, busyRx }) {
  const diagnosis = clinical.diagnosis;
  const activeSymptoms = (clinical.symptoms || []).map((s) => s.name || "").filter(Boolean);
  const meds = clinical.prescribed_meds || [];
  return (
    <div data-testid={SESSION_TIDS.clinicalActionsConsole} className="rounded-xl border border-border bg-card">
      <div className="px-5 py-4 border-b border-border flex items-center gap-2">
        <ClipboardList className="w-4 h-4" />
        <span className="font-display font-bold text-sm uppercase tracking-widest">Clinical Actions Console</span>
        <Button
          size="sm"
          onClick={onCreateRx}
          disabled={busyRx}
          data-testid={SESSION_TIDS.draftFromSessionBtn}
          className="ml-auto rounded-full h-8 text-xs"
        >
          <Pill className="w-3.5 h-3.5" /> {busyRx ? "Drafting…" : "Create Prescription"}
        </Button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-0 divide-y md:divide-y-0 md:divide-x divide-border">
        <div className="p-5">
          <div className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1.5">
            <ClipboardList className="w-3 h-3" /> Clinical Assessment
          </div>
          <div className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground mt-2">Diagnosis</div>
          <div className="text-sm font-semibold mt-0.5">{diagnosis || <span className="text-muted-foreground italic font-normal">Not yet assessed</span>}</div>
          {activeSymptoms.length > 0 && (
            <>
              <div className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground mt-3">Active Symptoms</div>
              <ul className="text-sm mt-1 space-y-1">
                {(clinical.symptoms || []).map((s, i) => (
                  <li key={i} className="flex items-center gap-1.5 flex-wrap">
                    <span>· {s.name}</span>
                    <AttributionBadge attr={s.attributed_to} compact />
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="p-5">
          <div className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1.5">
            <Pill className="w-3 h-3" /> Prescribed Meds
          </div>
          {meds.length === 0 ? (
            <div className="text-sm text-muted-foreground italic">None recorded.</div>
          ) : (
            <ul className="text-sm space-y-1">
              {meds.map((m, i) => (
                <li key={i}>
                  <span className="font-semibold">{m.name}</span>
                  {m.dose && <span className="text-muted-foreground"> · {m.dose}</span>}
                  <AttributionBadge attr={m.attributed_to} compact className="ml-1.5" />
                  {m.note && <div className="text-xs text-muted-foreground leading-snug">{m.note}</div>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="p-5">
          <div className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1.5">
            <CalendarClock className="w-3 h-3" /> Follow-Up & Review
          </div>
          <div className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground mt-2">Due Date</div>
          <div className="text-sm mt-0.5 text-muted-foreground italic">No return date scheduled.</div>
          {clinical.summary_note && (
            <>
              <div className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground mt-3">Summary</div>
              <div className="text-sm mt-1 leading-snug">{clinical.summary_note}</div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function LiveConversationTimeline({ segments, speakers }) {
  const labelById = Object.fromEntries((speakers || []).map((s) => [s.speaker_id, s.label]));
  return (
    <div data-testid={SESSION_TIDS.liveTimeline} className="rounded-xl border border-border bg-card">
      <div className="px-4 py-3 border-b border-border flex items-center gap-2">
        <span className="text-lg">💬</span>
        <span className="font-display font-bold text-sm">Live Conversation Timeline</span>
      </div>
      <div className="p-4 space-y-3 max-h-[400px] overflow-y-auto">
        {segments.length === 0 && (
          <div className="text-sm text-muted-foreground text-center py-6">No transcript yet.</div>
        )}
        {segments.map((seg, idx) => {
          const th = speakerTheme(seg.speaker_id);
          const who = labelById[seg.speaker_id] || seg.speaker_label || seg.speaker_id || "Unknown";
          return (
            <div key={seg.id || idx} className="flex items-start gap-2.5">
              <div className="w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold flex-shrink-0"
                   style={{ background: th.ring, color: "white" }}>
                {who.slice(0, 2)}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[11px]">
                  <span className="font-semibold" style={{ color: th.text }}>{who}</span>
                  <span className="mx-1.5 text-muted-foreground">·</span>
                  <span className="font-mono-clin text-muted-foreground">{new Date(seg.created_at).toLocaleTimeString()}</span>
                </div>
                <div className="text-sm mt-0.5 leading-snug">{seg.text}</div>
                {seg.ai_detected && seg.ai_detected.length > 0 && (
                  <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-mono-clin uppercase tracking-widest px-2 py-0.5 rounded-full"
                       style={{ background: "hsl(270 40% 96%)", color: "hsl(270 40% 40%)" }}>
                    <Sparkles className="w-2.5 h-2.5" /> AI: Detected {seg.ai_detected.join(" · ")}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MultilingualConsole({ langMix, segments }) {
  const [pane, setPane] = useState("raw");
  const utterancesText = segments.map((s) => `[${s.speaker_label || s.speaker_id}] ${s.text}`).join("\n\n");
  return (
    <div data-testid={SESSION_TIDS.multilingualConsole} className="rounded-xl border border-border bg-card">
      <div className="px-4 py-3 border-b border-border flex items-center gap-2">
        <Globe className="w-4 h-4" />
        <span className="font-display font-bold text-sm">Multilingual Console</span>
      </div>
      <div className="p-4">
        <div className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground mb-2">
          Detected Conversation Languages
        </div>
        {langMix.length === 0 ? (
          <div className="text-xs text-muted-foreground">No language data yet.</div>
        ) : (
          <div className="space-y-2.5">
            {langMix.map((l, i) => (
              <div key={l.code}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium">{langName(l.code)}</span>
                  <span className="font-mono-clin text-muted-foreground">{l.percent}%</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-[hsl(40_15%_92%)] overflow-hidden">
                  <div className="h-full rounded-full"
                       style={{ width: `${l.percent}%`, background: LANG_BAR_COLORS[i % LANG_BAR_COLORS.length] }} />
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-5 text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground mb-2">
          Translation Console
        </div>
        <div className="flex gap-1 mb-2 bg-[hsl(40_15%_94%)] rounded-md p-0.5 w-fit">
          {["raw", "normalized", "patient"].map((k) => (
            <button
              key={k}
              onClick={() => setPane(k)}
              className={`text-[11px] font-medium capitalize px-3 py-1 rounded ${pane === k ? "bg-white text-foreground shadow-sm" : "text-muted-foreground"}`}
            >
              {k}
            </button>
          ))}
        </div>
        <div className="text-xs whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto p-2 rounded-md bg-[hsl(40_15%_96%)]">
          {utterancesText || <span className="text-muted-foreground italic">No transcript yet.</span>}
        </div>
      </div>
    </div>
  );
}
