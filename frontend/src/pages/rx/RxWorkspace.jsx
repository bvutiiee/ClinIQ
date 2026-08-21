/**
 * RxWorkspace — Context-Aware Prescription Intelligence workspace.
 * Split layout: patient context (left) + medication composer (right).
 * Follows product brief Sections 3, 4, 8, 10, 18, 19, 20.
 */
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Loader2, Save, FileText, Printer, CheckCircle2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  getPrescription,
  updatePrescription,
  confirmPrescription,
  prescriptionPdfUrl,
  getRxWorkspaceContext,
  getRxCompleteness,
} from "@/lib/api";
import PatientContextPanel from "./PatientContextPanel";
import MedicineTypeahead from "./MedicineTypeahead";
import MedicationCard from "./MedicationCard";
import PrescriptionReviewModal from "./PrescriptionReviewModal";
import PatientPlanView from "./PatientPlanView";

export default function RxWorkspace() {
  const { rid } = useParams();
  const nav = useNavigate();
  const [rx, setRx] = useState(null);
  const [ctx, setCtx] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [warnings, setWarnings] = useState([]);

  useEffect(() => {
    if (!rid) return;
    Promise.all([getPrescription(rid), getRxWorkspaceContext(rid)])
      .then(([r, c]) => {
        // Ensure meds shape has all expected fields
        r.meds = (r.meds || []).map((m) => ({ ...m }));
        setRx(r);
        setCtx(c);
      })
      .catch(() => toast.error("Prescription not found"))
      .finally(() => setLoading(false));
  }, [rid]);

  const confirmed = rx?.status === "CONFIRMED";

  function setField(k, v) {
    setRx((x) => ({ ...x, [k]: v }));
  }
  function setMed(i, next) {
    setRx((x) => ({ ...x, meds: x.meds.map((m, idx) => (idx === i ? next : m)) }));
  }
  function removeMed(i) {
    setRx((x) => ({ ...x, meds: x.meds.filter((_, idx) => idx !== i) }));
  }
  function addMedFromRepo(med) {
    setRx((x) => ({
      ...x,
      meds: [
        ...(x.meds || []),
        {
          name: med.display,
          med_id: med.id,
          brand: med.brand || null,
          generic: med.generic,
          strength: med.strength,
          form: med.form,
          route: med.route,
          dose: "",
          frequency: "",
          duration: "",
          food_instruction: "",
          purpose: "",
          patient_instruction: "",
          precautions: "",
        },
      ],
    }));
    toast.success(`Added: ${med.display}`);
  }
  function addBlankMed() {
    setRx((x) => ({ ...x, meds: [...(x.meds || []), { name: "" }] }));
  }

  async function saveDraft() {
    if (!rx) return;
    setSaving(true);
    try {
      const payload = {
        diagnosis: rx.diagnosis,
        meds: rx.meds,
        instructions: rx.instructions,
        follow_up: rx.follow_up,
        status: rx.status === "CONFIRMED" ? "CONFIRMED" : "DOCTOR_EDITED",
      };
      const updated = await updatePrescription(rid, payload);
      setRx(updated);
      toast.success("Draft saved");
    } catch (e) {
      toast.error("Save failed: " + (e?.response?.data?.detail || e.message));
    } finally {
      setSaving(false);
    }
  }

  async function openReview() {
    if (!rx?.meds?.length) {
      toast.error("Add at least one medicine before confirming");
      return;
    }
    // Save current state first, then load completeness warnings
    await saveDraft();
    try {
      const c = await getRxCompleteness(rid);
      setWarnings(c.warnings || []);
    } catch {
      setWarnings([]);
    }
    setReviewOpen(true);
  }

  async function doConfirm() {
    setConfirming(true);
    try {
      const updated = await confirmPrescription(rid, {
        meds: rx.meds,
        diagnosis: rx.diagnosis,
        instructions: rx.instructions,
        follow_up: rx.follow_up,
      });
      setRx(updated);
      setReviewOpen(false);
      toast.success("Prescription confirmed — patient plan is now available.");
    } catch (e) {
      toast.error("Confirm failed: " + (e?.response?.data?.detail || e.message));
    } finally {
      setConfirming(false);
    }
  }

  if (loading) {
    return (
      <div className="p-12 flex items-center gap-2 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading workspace…
      </div>
    );
  }
  if (!rx) return <div className="p-12 text-center">Prescription not found.</div>;

  return (
    <div className="flex flex-col lg:flex-row min-h-[calc(100vh-4rem)]" data-testid="rx-workspace">
      <PatientContextPanel context={ctx} />

      {/* Main composer */}
      <main className="flex-1 px-6 py-6 max-w-4xl mx-auto w-full">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => nav(-1)}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div>
              <h1 className="font-display text-2xl font-extrabold" data-testid="rx-workspace-title">
                Prescription Workspace
              </h1>
              <div className="flex items-center gap-2 mt-0.5">
                <StatusBadge status={rx.status || "DRAFT"} />
                <span className="text-xs text-muted-foreground">Rx {rx.id?.slice(-8)}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={saveDraft} disabled={saving} data-testid="rx-save-draft-btn">
              {saving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Save className="h-4 w-4 mr-1" />}
              Save Draft
            </Button>
            {confirmed ? (
              <a href={prescriptionPdfUrl(rid)} target="_blank" rel="noreferrer">
                <Button variant="outline" data-testid="rx-download-pdf-btn">
                  <Printer className="h-4 w-4 mr-1" /> PDF
                </Button>
              </a>
            ) : (
              <Button onClick={openReview} disabled={saving} data-testid="rx-review-open-btn">
                <CheckCircle2 className="h-4 w-4 mr-1" /> Review & Confirm
              </Button>
            )}
          </div>
        </div>

        {/* Diagnosis */}
        <div className="mb-6">
          <Label className="text-xs mb-1">Diagnosis / Impression</Label>
          <Input
            data-testid="rx-diagnosis"
            placeholder="e.g. Viral fever with body ache"
            value={rx.diagnosis || ""}
            onChange={(e) => setField("diagnosis", e.target.value)}
            disabled={confirmed}
          />
        </div>

        {/* Medicine typeahead */}
        {!confirmed ? (
          <div className="mb-6">
            <Label className="text-xs mb-2 flex items-center gap-1">
              <Sparkles className="h-3 w-3 text-primary" />
              Add Medicine (context-aware suggestions)
            </Label>
            <MedicineTypeahead
              sessionId={rx.session_id}
              onSelect={addMedFromRepo}
            />
            <div className="mt-2">
              <Button variant="ghost" size="sm" onClick={addBlankMed} data-testid="rx-add-blank-med">
                + Add custom medicine
              </Button>
            </div>
          </div>
        ) : null}

        {/* Meds list */}
        <div className="space-y-4 mb-6" data-testid="rx-med-list">
          {(rx.meds || []).length === 0 ? (
            <div className="rounded-lg border border-dashed border-muted-foreground/30 p-8 text-center text-muted-foreground text-sm">
              No medicines yet. Search above to add one.
            </div>
          ) : (
            (rx.meds || []).map((m, i) => (
              <MedicationCard
                key={i}
                rxId={rid}
                med={m}
                index={i}
                onChange={(next) => setMed(i, next)}
                onRemove={() => removeMed(i)}
              />
            ))
          )}
        </div>

        {/* General instructions */}
        <div className="grid gap-4 sm:grid-cols-2 mb-6">
          <div>
            <Label className="text-xs mb-1">General Instructions</Label>
            <Textarea
              rows={2}
              data-testid="rx-instructions"
              placeholder="e.g. Rest, plenty of fluids"
              value={rx.instructions || ""}
              onChange={(e) => setField("instructions", e.target.value)}
              disabled={confirmed}
            />
          </div>
          <div>
            <Label className="text-xs mb-1">Follow-up</Label>
            <Input
              data-testid="rx-follow-up"
              placeholder="e.g. Review in 3 days if fever persists"
              value={rx.follow_up || ""}
              onChange={(e) => setField("follow_up", e.target.value)}
              disabled={confirmed}
            />
          </div>
        </div>

        {/* Patient plan (post-confirm) */}
        {confirmed ? <PatientPlanView rxId={rid} /> : null}

        <div className="mt-8 text-xs text-muted-foreground border-t border-border pt-4">
          <b className="text-foreground">AI proposes. Doctor decides.</b> Every AI-highlighted field is editable. Numerical dosages and medicine names are preserved verbatim.
        </div>
      </main>

      <PrescriptionReviewModal
        open={reviewOpen}
        onOpenChange={setReviewOpen}
        meds={rx.meds || []}
        warnings={warnings}
        onConfirm={doConfirm}
        saving={confirming}
      />
    </div>
  );
}

function StatusBadge({ status }) {
  const map = {
    DRAFT: "bg-muted text-muted-foreground",
    AI_SUGGESTED: "bg-primary/10 text-primary",
    DOCTOR_REVIEW: "bg-blue-50 text-blue-800",
    DOCTOR_EDITED: "bg-emerald-50 text-emerald-800",
    CONFIRMED: "bg-emerald-600 text-white",
    CANCELLED: "bg-red-50 text-red-800",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${map[status] || map.DRAFT}`}
      data-testid="rx-status-badge"
    >
      {status.replace("_", " ")}
    </span>
  );
}
