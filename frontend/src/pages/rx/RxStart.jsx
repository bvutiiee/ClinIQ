/**
 * RxStart — lightweight "start a new prescription" screen.
 * Collects patient name + optional session link, creates an empty draft,
 * then redirects into the Rx Workspace. Replaces the old /prescriptions/new
 * flow so users land in the AI-assisted UI even for fresh prescriptions.
 */
import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Sparkles, Loader2, ArrowRight, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createPrescription, listPatients } from "@/lib/api";

export default function RxStart() {
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [starting, setStarting] = useState(false);
  const [recent, setRecent] = useState([]);

  useEffect(() => {
    listPatients().then((r) => setRecent((r || []).slice(0, 8))).catch(() => {});
  }, []);

  async function start(preName) {
    const patientName = (preName || name).trim();
    if (!patientName) {
      toast.error("Enter a patient name to begin");
      return;
    }
    setStarting(true);
    try {
      const rx = await createPrescription({
        patient_name: patientName,
        diagnosis: diagnosis.trim() || undefined,
        meds: [],
      });
      toast.success("Draft created — opening workspace…");
      nav(`/prescriptions/${rx.id}/workspace`, { replace: true });
    } catch (e) {
      toast.error("Failed to start", { description: e?.response?.data?.detail || e.message });
      setStarting(false);
    }
  }

  return (
    <div
      className="max-w-3xl mx-auto px-6 py-12"
      data-testid="rx-start-page"
    >
      <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-primary font-semibold mb-2">
        <Sparkles className="h-3.5 w-3.5" />
        Context-Aware Prescription Workspace
      </div>
      <h1 className="font-display text-3xl font-extrabold tracking-tight">
        Start a new prescription
      </h1>
      <p className="text-sm text-muted-foreground mt-1">
        AI proposes. You review, edit and explicitly confirm. Doctor remains the
        final decision-maker.
      </p>

      <div className="mt-8 rounded-xl border border-border bg-card p-6 space-y-4">
        <div>
          <Label className="text-xs mb-1">Patient name <span className="text-red-500">*</span></Label>
          <Input
            data-testid="rx-start-patient-name"
            placeholder="e.g. Ramesh Kumar"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && start()}
            autoFocus
          />
        </div>
        <div>
          <Label className="text-xs mb-1">Diagnosis / impression (optional)</Label>
          <Input
            data-testid="rx-start-diagnosis"
            placeholder="e.g. Viral fever with body ache"
            value={diagnosis}
            onChange={(e) => setDiagnosis(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && start()}
          />
        </div>
        <div className="flex items-center justify-between gap-3 pt-2">
          <Link to="/prescriptions" className="text-xs text-muted-foreground hover:text-foreground">
            ← Back to prescriptions
          </Link>
          <Button
            onClick={() => start()}
            disabled={starting || !name.trim()}
            data-testid="rx-start-btn"
            className="rounded-full"
          >
            {starting ? (
              <><Loader2 className="h-4 w-4 mr-1 animate-spin" /> Starting…</>
            ) : (
              <>Open Workspace <ArrowRight className="h-4 w-4 ml-1" /></>
            )}
          </Button>
        </div>
      </div>

      {recent.length > 0 ? (
        <div className="mt-10">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
            <Users className="h-3.5 w-3.5" />
            Or start for a recent patient
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {recent.map((p) => (
              <button
                key={p.patient_key}
                type="button"
                onClick={() => start(p.patient_name)}
                disabled={starting}
                className="text-left rounded-lg border border-border bg-card px-4 py-3 hover:border-primary hover:bg-primary/5 transition-colors disabled:opacity-50"
                data-testid={`rx-start-recent-${p.patient_key}`}
              >
                <div className="font-medium text-sm">{p.patient_name}</div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {p.visit_count} visit{p.visit_count > 1 ? "s" : ""}
                  {p.latest_diagnosis ? ` · latest: ${p.latest_diagnosis}` : ""}
                </div>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="mt-10 rounded-md border border-dashed border-muted-foreground/30 bg-muted/30 p-4 text-xs text-muted-foreground leading-relaxed">
        <b className="text-foreground">Prefer the classic form?</b> Use{" "}
        <Link to="/prescriptions" className="text-primary hover:underline">
          Prescriptions → Legacy
        </Link>{" "}
        to open any existing Rx in the old editor.
      </div>
    </div>
  );
}
