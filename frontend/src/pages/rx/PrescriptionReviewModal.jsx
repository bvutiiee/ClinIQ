/**
 * PrescriptionReviewModal — final review before Confirm & Generate.
 * Shows completeness warnings, AI-accepted vs doctor-edited counts, and
 * requires an explicit "Confirm & Generate" click.
 */
import { AlertTriangle, Check, X, Sparkles, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export default function PrescriptionReviewModal({
  open,
  onOpenChange,
  meds = [],
  warnings = [],
  onConfirm,
  saving,
}) {
  const totalMeds = meds.length;
  const withAi = meds.filter((m) => m.ai_suggestion).length;
  const modified = meds.filter((m) => (m.doctor_modified_fields || []).length > 0).length;
  const aiUnmodified = withAi - modified;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-testid="rx-review-modal">
        <DialogHeader>
          <DialogTitle className="font-display">Review Prescription</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Summary stats */}
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Medicines" value={totalMeds} />
            <Stat label="AI accepted" value={aiUnmodified} icon={Sparkles} tone="primary" />
            <Stat label="Doctor edited" value={modified} icon={Pencil} tone="emerald" />
          </div>

          {/* Warnings */}
          {warnings.length > 0 ? (
            <div
              className="rounded-md border border-amber-200 bg-amber-50 p-3"
              data-testid="rx-review-warnings"
            >
              <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm mb-2">
                <AlertTriangle className="h-4 w-4" />
                {warnings.length} completeness note{warnings.length > 1 ? "s" : ""}
              </div>
              <ul className="space-y-1 text-sm text-amber-900">
                {warnings.slice(0, 6).map((w, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1 w-1 rounded-full bg-amber-500 shrink-0" />
                    <span>
                      {w.med ? <b>{w.med}: </b> : null}{w.message}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="text-xs text-amber-800 mt-2 italic">
                These are notes — you can still confirm.
              </div>
            </div>
          ) : (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 flex items-center gap-2">
              <Check className="h-4 w-4" />
              No completeness issues detected.
            </div>
          )}

          <div className="text-xs text-muted-foreground">
            Confirming will finalize the prescription and unlock the patient-friendly plan (English + Hindi). AI suggestions and any doctor modifications will be preserved in the audit trail.
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            data-testid="rx-review-back-btn"
          >
            <X className="h-4 w-4 mr-1" /> Back to Edit
          </Button>
          <Button
            onClick={onConfirm}
            disabled={saving || totalMeds === 0}
            data-testid="rx-review-confirm-btn"
          >
            <Check className="h-4 w-4 mr-1" />
            {saving ? "Confirming…" : "Confirm & Generate"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Stat({ label, value, icon: Icon, tone = "muted" }) {
  const tones = {
    muted: "text-muted-foreground",
    primary: "text-primary",
    emerald: "text-emerald-600",
  };
  return (
    <div className="rounded-md border border-border p-3 text-center">
      <div className={`text-2xl font-bold ${tones[tone]}`}>{value}</div>
      <div className="text-xs text-muted-foreground flex items-center justify-center gap-1 mt-0.5">
        {Icon ? <Icon className="h-3 w-3" /> : null}
        {label}
      </div>
    </div>
  );
}
