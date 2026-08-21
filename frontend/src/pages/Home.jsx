import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Mic, Waves, Users, Languages, Sparkles, ArrowRight, Activity, HeartPulse,
  Ticket, Pill, ClipboardList, Stethoscope,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger, DialogDescription,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { SESSION_TIDS } from "@/constants/testIds";
import { createSession, listSessions, opdListQueue, listPrescriptions } from "@/lib/api";
import ECGLine from "@/components/decor/ECGLine";
import LiveDot from "@/components/decor/LiveDot";
import VitalStat from "@/components/decor/VitalStat";

const FEATURES = [
  { icon: Users,     title: "Dynamic Speaker Count",
    body: "Two lanes for Doctor & Patient — a 3rd, 4th, 5th speaker is added inline the moment they speak." },
  { icon: Waves,     title: "Unsupervised Voice Profiling",
    body: "No enrollment. Session-scoped embeddings + cosine matching decide when a voice is truly new." },
  { icon: Languages, title: "Any Regional Language",
    body: "Hindi, Tamil, Telugu, Bengali, Marathi, Kannada and 90+ more — auto-detected per utterance." },
  { icon: Sparkles,  title: "Overlap-aware Reports",
    body: "Two people talking at once? We flag it. Rename Speaker 3 → Nurse Priya and generate a grouped visit report." },
];

const EMDASH = "—";

export default function Home() {
  const [open, setOpen] = useState(false);
  const [patient, setPatient] = useState("");
  const [title, setTitle] = useState("");
  const [useSaved, setUseSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();

  // Vitals: opd waiting count, patients today, sessions this week, active rx.
  // All endpoints are auth-gated — on 401 we simply show an em-dash. That's
  // the same behavior every real hospital monitor uses when a signal is lost.
  const [vitals, setVitals] = useState({
    waiting: EMDASH, inConsult: EMDASH, sessionsToday: EMDASH, rxThisWeek: EMDASH,
  });
  useEffect(() => {
    let alive = true;
    async function loadStat(fn, key, mapper) {
      try { const r = await fn(); if (alive) setVitals(v => ({ ...v, [key]: mapper(r) })); }
      catch { /* keep em-dash on failure */ }
    }
    loadStat(() => opdListQueue({}), "waiting",       r => r.stats?.waiting ?? 0);
    loadStat(() => opdListQueue({}), "inConsult",     r => r.stats?.["in-consult"] ?? 0);
    loadStat(() => listSessions(),   "sessionsToday", r => (r?.length ?? 0));
    loadStat(() => listPrescriptions(),"rxThisWeek",  r => (r?.length ?? 0));
    return () => { alive = false; };
  }, []);

  async function handleStart() {
    setBusy(true);
    try {
      const s = await createSession({
        patient_name: patient.trim() || null,
        title: title.trim() || null,
        use_saved_profiles: useSaved,
      });
      toast.success("Consultation session created");
      nav(`/sessions/${s.id}/live`);
    } catch (e) {
      toast.error("Failed to create session", { description: e?.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-[1400px] mx-auto px-6 py-10 lg:py-14">
      {/* Live-monitor strip — anchors the whole dashboard as a clinical surface */}
      <div className="flex items-center gap-3 mb-6 text-[hsl(163_38%_18%)]">
        <LiveDot color="hsl(10 60% 55%)" size={7} />
        <span className="text-[10px] font-mono-clin uppercase tracking-[0.22em] text-muted-foreground">
          bedside monitor · today
        </span>
        <div className="flex-1 opacity-80"><ECGLine height={22} strokeWidth={1.4} opacity={0.55} /></div>
        <span className="text-[10px] font-mono-clin text-muted-foreground">
          {new Date().toLocaleDateString(undefined, { weekday: "short", day: "2-digit", month: "short" })}
        </span>
      </div>

      <section className="grid md:grid-cols-[1.15fr_0.85fr] gap-10 lg:gap-14 items-start">
        <div>
          <div className="inline-flex items-center gap-2 text-[11px] font-mono-clin uppercase tracking-widest border border-border rounded-full px-3 py-1 text-muted-foreground mb-6">
            <LiveDot color="hsl(10 60% 55%)" size={5} /> live diarization engine v1
          </div>
          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-[1.02]">
            The consultation<br />
            <span className="text-[hsl(10_45%_56%)]">hears every voice.</span>
          </h1>
          <p className="mt-6 text-base md:text-lg text-muted-foreground max-w-xl leading-relaxed">
            CliniQ transcribes doctor–patient conversations in real time and,
            uniquely, notices when a <em>third</em> person joins the room. New
            speakers are added on the fly — nurse, family, translator — and
            labelled inline in the chat transcript.
          </p>

          <div className="flex flex-wrap items-center gap-3 mt-8">
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button
                  size="lg"
                  data-testid={SESSION_TIDS.startCta}
                  className="rounded-full h-11 px-6 text-sm font-semibold"
                >
                  <Mic className="w-4 h-4" /> Start New Consultation
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle className="font-display text-2xl">Start a consultation</DialogTitle>
                  <DialogDescription>
                    The system will listen and diarize automatically. You can rename speakers any time.
                  </DialogDescription>
                </DialogHeader>
                <div className="grid gap-4 py-2">
                  <div className="grid gap-1.5">
                    <Label htmlFor="patient">Patient name (optional)</Label>
                    <Input
                      id="patient"
                      data-testid={SESSION_TIDS.patientNameInput}
                      value={patient}
                      onChange={(e) => setPatient(e.target.value)}
                      placeholder="e.g. Anitha Ramesh"
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="title">Session title (optional)</Label>
                    <Input
                      id="title"
                      data-testid={SESSION_TIDS.sessionTitleInput}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. Follow-up, Sept 12"
                    />
                  </div>
                  <div className="flex items-start gap-2.5 mt-2 p-3 rounded-md border border-border bg-[hsl(40_15%_96%)]">
                    <Checkbox
                      id="use-saved"
                      checked={useSaved}
                      onCheckedChange={(v) => setUseSaved(!!v)}
                      data-testid={SESSION_TIDS.useSavedProfilesToggle}
                      className="mt-0.5"
                    />
                    <div className="flex-1">
                      <Label htmlFor="use-saved" className="text-sm cursor-pointer">
                        Match against saved voice profiles
                      </Label>
                      <div className="text-xs text-muted-foreground mt-0.5 leading-snug">
                        Pre-seeds the session with your saved voices (Doctor, regulars). New voices are still added on the fly.
                      </div>
                    </div>
                  </div>
                </div>
                <DialogFooter>
                  <Button
                    onClick={handleStart}
                    disabled={busy}
                    data-testid={SESSION_TIDS.createDialogConfirm}
                    className="rounded-full"
                  >
                    {busy ? "Creating…" : "Begin"} <ArrowRight className="w-4 h-4" />
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <a href="/sessions" className="text-sm font-medium text-muted-foreground hover:text-primary transition-colors">
              View previous consultations →
            </a>
            <a
              href="/kiosk"
              target="_blank"
              rel="noreferrer"
              className="text-sm font-medium text-muted-foreground hover:text-primary transition-colors"
              data-testid="home-open-kiosk"
            >
              Open OPD Kiosk ↗
            </a>
          </div>
        </div>

        {/* Live monitor panel — with animated ECG strip along the top */}
        <div className="relative rounded-2xl border border-border bg-card overflow-hidden bento-card">
          {/* animated ECG monitor strip */}
          <div
            className="ecg-strip border-b border-border bg-[hsl(163_38%_18%)]"
            style={{ color: "hsl(163 55% 70%)" }}
          >
            <ECGLine height={34} strokeWidth={1.6} opacity={0.9} />
          </div>
          <div className="px-5 py-3 border-b border-border flex items-center gap-3 bg-[hsl(40_15%_98%)]">
            <LiveDot color="hsl(10 60% 55%)" />
            <span className="text-[10px] font-mono-clin uppercase tracking-[0.22em] text-muted-foreground">
              live · demo · room-3
            </span>
            <span className="ml-auto text-[10px] font-mono-clin text-muted-foreground">
              chunk 04 · 3.9s · 44.1kHz
            </span>
          </div>
          <div className="p-5 space-y-3 rx-grid-bg">
            <MockBubble idx={0} label="Doctor" text="Since when are you feeling this chest tightness?" lang="English" />
            <MockBubble idx={1} label="Patient" text="Doctor, kal raat se hi, sotay waqt zyada hoti hai." lang="Hindi" />
            <MockBubble idx={0} label="Doctor" text="Any breathlessness or sweating?" lang="English" />
            <div className="pl-2 py-2 -mx-1 border-l-2 border-[hsl(10_45%_56%)] bg-[hsl(10_45%_56%/0.06)] rounded-r-md">
              <div className="text-[10px] font-mono-clin uppercase tracking-widest text-[hsl(10_45%_40%)] flex items-center gap-1.5">
                <LiveDot color="hsl(10 60% 55%)" size={5} /> new speaker detected
              </div>
              <div className="text-xs text-muted-foreground mt-0.5">Speaker 3 joined the conversation.</div>
            </div>
            <MockBubble idx={2} label="Speaker 3" text="Sir, main unki beti hoon — raat ko woh do baar utthin." lang="Hindi" />
          </div>
        </div>
      </section>

      {/* Vitals dashboard — bedside-monitor style stat cards */}
      <section className="mt-10 lg:mt-14">
        <div className="flex items-baseline justify-between mb-3">
          <div className="text-[10px] font-mono-clin uppercase tracking-[0.22em] text-muted-foreground">
            Clinic vitals
          </div>
          <div className="text-[10px] font-mono-clin text-muted-foreground">
            refreshed just now
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <VitalStat icon={Ticket}      tone="mint"  label="OPD waiting"      value={vitals.waiting}       unit="patients" live data-testid="home-vital-waiting" />
          <VitalStat icon={Stethoscope} tone="coral" label="In consultation"  value={vitals.inConsult}     unit="active"   live data-testid="home-vital-inconsult" />
          <VitalStat icon={Activity}    tone="amber" label="Sessions today"   value={vitals.sessionsToday} unit="recorded"       data-testid="home-vital-sessions" />
          <VitalStat icon={Pill}        tone="slate" label="Prescriptions"    value={vitals.rxThisWeek}    unit="this week"      data-testid="home-vital-rx" />
        </div>
      </section>

      {/* Feature bento — reintroduced with clinical iconography + LED accent */}
      <section className="mt-10 lg:mt-14">
        <div className="flex items-baseline justify-between mb-3">
          <div className="text-[10px] font-mono-clin uppercase tracking-[0.22em] text-muted-foreground">
            What CliniQ does under the hood
          </div>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-3">
          {FEATURES.map((f, i) => (
            <div key={f.title} className="rounded-2xl border border-border bg-card p-5 bento-card relative overflow-hidden">
              <div className="absolute top-3 right-3"><LiveDot color={["hsl(163 55% 40%)","hsl(200 45% 45%)","hsl(35 65% 45%)","hsl(10 60% 55%)"][i]} size={5} /></div>
              <div className="w-9 h-9 rounded-md flex items-center justify-center bg-[hsl(163_30%_92%)]">
                <f.icon className="w-4.5 h-4.5 text-[hsl(163_38%_18%)]" />
              </div>
              <div className="mt-4 font-display font-bold text-base">{f.title}</div>
              <div className="mt-1.5 text-sm text-muted-foreground leading-relaxed">{f.body}</div>
              <div className="mt-4 -mx-5 -mb-5" style={{ color: ["hsl(163 45% 30%)","hsl(200 45% 45%)","hsl(35 65% 45%)","hsl(10 55% 45%)"][i] }}>
                <ECGLine height={18} strokeWidth={1.1} opacity={0.55} />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function MockBubble({ idx, label, text, lang }) {
  const palette = [
    "hsl(163 38% 18%)",
    "hsl(200 40% 38%)",
    "hsl(35 65% 42%)",
  ];
  const soft = ["hsl(163 30% 94%)", "hsl(200 40% 95%)", "hsl(35 65% 96%)"][idx];
  return (
    <div className="flex items-start gap-3 bubble-in">
      <span
        className="mt-1 w-2 h-2 rounded-full flex-shrink-0"
        style={{ background: palette[idx] }}
      />
      <div className="flex-1">
        <div className="flex items-center gap-2 text-[11px] font-semibold" style={{ color: palette[idx] }}>
          {label}
          <span className="text-[9px] font-mono-clin uppercase tracking-widest border border-border rounded-full px-1.5 py-[1px] text-muted-foreground">
            {lang}
          </span>
        </div>
        <div
          className="mt-1 inline-block rounded-md px-3 py-2 text-sm leading-snug"
          style={{ background: soft, color: palette[idx] }}
        >
          {text}
        </div>
      </div>
    </div>
  );
}
