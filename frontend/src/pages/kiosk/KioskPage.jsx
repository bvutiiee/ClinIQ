import { useCallback, useState } from "react";
import { Activity, Sparkles, ArrowRight, Timer, RotateCw, HeartPulse } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import StepProgress from "./components/StepProgress";
import StepPhone from "./steps/StepPhone";
import StepIdentity from "./steps/StepIdentity";
import StepSelfie from "./steps/StepSelfie";
import StepDemographics from "./steps/StepDemographics";
import StepComplaint from "./steps/StepComplaint";
import StepConfirmation from "./steps/StepConfirmation";
import { useIdleReset } from "./hooks/useIdleReset";
import { opdRegister } from "@/lib/api";
import { KIOSK_TIDS } from "@/constants/opd";
import ECGLine from "@/components/decor/ECGLine";
import LiveDot from "@/components/decor/LiveDot";

const EMPTY = {
  phone: "", verify_token: "",
  id_type: "aadhaar", id_number: "",
  liveness_passed: false, liveness_details: null,
  name: "", dob: "", gender: "", address: "",
  complaint: "", department: "general",
};

export default function KioskPage() {
  const [step, setStep] = useState("landing");  // landing|phone|identity|selfie|demo|complaint|done
  const [data, setData] = useState(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [reg, setReg] = useState(null);

  const reset = useCallback(() => {
    setStep("landing");
    setData(EMPTY);
    setReg(null);
    setSubmitting(false);
  }, []);

  // Idle reset only fires when the wizard is *idle mid-flow* — never on landing
  // or on the confirmation screen (which has its own countdown).
  const activeFlow = step !== "landing" && step !== "done";
  const { secondsLeft, showWarning } = useIdleReset({
    timeoutMs: 60_000,
    onIdle: activeFlow ? reset : undefined,
  });

  async function submit(complaintData) {
    const payload = { ...data, ...complaintData };
    setSubmitting(true);
    try {
      const r = await opdRegister({
        verify_token: payload.verify_token,
        phone: payload.phone,
        id_type: payload.id_type,
        id_number: payload.id_number,
        name: payload.name,
        dob: payload.dob,
        gender: payload.gender,
        address: payload.address,
        complaint: payload.complaint,
        department: payload.department,
        liveness_passed: payload.liveness_passed,
        liveness_details: payload.liveness_details,
      });
      setReg(r);
      setStep("done");
      toast.success(`Token ${r.token_display} issued`);
    } catch (e) {
      toast.error("Registration failed", {
        description: e?.response?.data?.detail || e.message,
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[hsl(40_20%_98%)] flex flex-col">
      {/* Header */}
      <header className="border-b border-border bg-white/70 backdrop-blur">
        <div className="max-w-5xl mx-auto px-8 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-md flex items-center justify-center" style={{ background: "hsl(163 38% 18%)" }}>
              <Activity className="w-5 h-5 text-white" />
            </span>
            <div>
              <div className="font-display text-lg font-extrabold tracking-tight leading-none">
                CliniQ<span className="text-[hsl(10_45%_56%)]">.</span> OPD Kiosk
              </div>
              <div className="text-[9px] font-mono-clin uppercase tracking-widest text-muted-foreground mt-1">
                self-service registration
              </div>
            </div>
          </div>
          {activeFlow && (
            <div
              data-testid={KIOSK_TIDS.idleReset}
              className={`flex items-center gap-2 text-xs font-mono-clin rounded-full px-3 py-1.5 border ${
                showWarning ? "border-red-300 bg-red-50 text-red-700 animate-pulse" : "border-border text-muted-foreground"
              }`}
            >
              <Timer className="w-3.5 h-3.5" /> auto-reset in {secondsLeft}s
              <button
                onClick={reset}
                className="ml-2 opacity-70 hover:opacity-100"
                title="Restart"
                data-testid={KIOSK_TIDS.restartBtn}
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-5xl mx-auto w-full px-6 py-8">
        {step !== "landing" && (
          <div className="mb-4">
            <StepProgress current={step === "done" ? "done" : step} />
          </div>
        )}

        {step === "landing" && (
          <div className="relative py-8 lg:py-14">
            {/* Backdrop: subtle graph paper + centered target mark */}
            <div className="absolute inset-0 rx-grid-bg-lg opacity-40 pointer-events-none rounded-3xl" />
            <div className="relative text-center space-y-8">
              {/* Monitor strip along the top */}
              <div className="max-w-3xl mx-auto flex items-center gap-3 mb-6 text-[hsl(163_38%_18%)]">
                <LiveDot color="hsl(10 60% 55%)" size={7} />
                <span className="text-[10px] font-mono-clin uppercase tracking-[0.22em] text-muted-foreground">
                  self-registration kiosk · online
                </span>
                <div className="flex-1 opacity-80"><ECGLine height={22} strokeWidth={1.4} opacity={0.55} /></div>
                <span className="text-[10px] font-mono-clin text-muted-foreground">
                  {new Date().toLocaleDateString(undefined, { weekday: "short", day: "2-digit", month: "short" })}
                </span>
              </div>

              <div className="inline-flex items-center gap-2 text-[11px] font-mono-clin uppercase tracking-widest border border-border rounded-full px-3 py-1 text-muted-foreground bg-white/60 backdrop-blur">
                <span className="target-mark" />
                skip the queue · register in 90 seconds
              </div>
              <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight">
                Register for OPD
                <br/>
                <span className="text-[hsl(10_45%_56%)]">on your own.</span>
              </h1>
              <p className="max-w-xl mx-auto text-muted-foreground text-lg">
                No paperwork. No forms. Just your phone and Aadhaar — you'll get a token number and department queue position in under two minutes.
              </p>
              <div className="pt-2">
                <Button
                  size="lg"
                  className="rounded-full h-14 px-10 text-base font-semibold shadow-lg shadow-[hsl(163_38%_18%)]/15"
                  onClick={() => setStep("phone")}
                  data-testid={KIOSK_TIDS.landingStart}
                >
                  <Sparkles className="w-5 h-5" /> Tap to start <ArrowRight className="w-5 h-5" />
                </Button>
              </div>

              {/* Step overview — bento */}
              <div className="pt-8 grid grid-cols-2 md:grid-cols-4 gap-3 max-w-3xl mx-auto text-sm">
                <StepCard n="1" title="Verify phone"   sub="6-digit OTP" tone="mint"  />
                <StepCard n="2" title="Show your ID"   sub="Aadhaar / Passport / Voter" tone="coral" />
                <StepCard n="3" title="Selfie liveness" sub="2 quick blinks" tone="amber" />
                <StepCard n="4" title="Get your token" sub="Assigned to a doctor" tone="mint" />
              </div>

              {/* Vitals footer — animated ECG strip signals 'live' */}
              <div className="max-w-3xl mx-auto pt-6" style={{ color: "hsl(163 45% 30%)" }}>
                <div className="ecg-strip"><ECGLine height={26} strokeWidth={1.4} opacity={0.55} /></div>
                <div className="flex items-center gap-2 justify-center mt-2 text-[10px] font-mono-clin uppercase tracking-[0.22em] text-muted-foreground">
                  <HeartPulse className="w-3 h-3" /> monitored · encrypted in transit · data never sold
                </div>
              </div>
            </div>
          </div>
        )}

        {step === "phone" && (
          <StepPhone
            onDone={(d) => { setData(v => ({ ...v, ...d })); setStep("identity"); }}
          />
        )}
        {step === "identity" && (
          <StepIdentity
            onBack={() => setStep("phone")}
            onDone={(d) => { setData(v => ({ ...v, ...d })); setStep("selfie"); }}
          />
        )}
        {step === "selfie" && (
          <StepSelfie
            onBack={() => setStep("identity")}
            onDone={(d) => { setData(v => ({ ...v, ...d })); setStep("demo"); }}
          />
        )}
        {step === "demo" && (
          <StepDemographics
            onBack={() => setStep("selfie")}
            onDone={(d) => { setData(v => ({ ...v, ...d })); setStep("complaint"); }}
          />
        )}
        {step === "complaint" && (
          <StepComplaint
            onBack={() => setStep("demo")}
            onSubmit={submit}
            submitting={submitting}
          />
        )}
        {step === "done" && (
          <StepConfirmation registration={reg} onReset={reset} />
        )}
      </main>

      <footer className="text-[10px] font-mono-clin text-center text-muted-foreground py-4 border-t border-border/60">
        CliniQ OPD Kiosk · your ID is masked, your phone is encrypted in transit
      </footer>
    </div>
  );
}

function StepCard({ n, title, sub, tone = "mint" }) {
  const dot = { mint: "hsl(163 55% 40%)", coral: "hsl(10 60% 55%)", amber: "hsl(35 75% 55%)" }[tone];
  const bg  = { mint: "hsl(163 30% 92%)", coral: "hsl(10 45% 94%)",  amber: "hsl(35 65% 92%)" }[tone];
  const fg  = { mint: "hsl(163 38% 18%)", coral: "hsl(10 55% 30%)",  amber: "hsl(30 55% 28%)" }[tone];
  return (
    <div className="rounded-xl border border-border bg-white p-4 text-left bento-card relative overflow-hidden">
      <div className="absolute top-3 right-3">
        <span
          style={{
            display: "inline-block", width: 6, height: 6, borderRadius: 999,
            background: dot, boxShadow: `0 0 0 2px ${dot}22`,
          }}
        />
      </div>
      <div
        className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold"
        style={{ background: bg, color: fg }}
      >
        {n}
      </div>
      <div className="mt-2 font-display font-bold text-sm">{title}</div>
      <div className="text-xs text-muted-foreground mt-0.5">{sub}</div>
    </div>
  );
}
