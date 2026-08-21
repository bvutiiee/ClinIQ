/**
 * MedicationCard — one card per prescribed medicine.
 * Shows AI-suggested fields visually distinct from doctor-edited fields.
 * Doctor can edit any field, or trash the medicine entirely.
 */
import { useState } from "react";
import { Trash2, Sparkles, Check, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { rxAiSuggestMed } from "@/lib/api";
import { toast } from "sonner";

const FIELDS = [
  { key: "dose", label: "Dose", ph: "e.g. 1 tablet" },
  { key: "frequency", label: "Frequency", ph: "e.g. 1-0-1" },
  { key: "duration", label: "Duration", ph: "e.g. 3 days" },
  { key: "route", label: "Route", ph: "e.g. Oral" },
  { key: "food_instruction", label: "Food", ph: "e.g. After food" },
  { key: "purpose", label: "Purpose", ph: "Why prescribed" },
];

export default function MedicationCard({ rxId, med, index, onChange, onRemove }) {
  const [suggesting, setSuggesting] = useState(false);

  function setField(k, v) {
    // If doctor edits an AI-suggested field, record that they modified it
    const modifiedFields = new Set(med.doctor_modified_fields || []);
    if (med.ai_suggestion && med.ai_suggestion[k] !== undefined && med.ai_suggestion[k] !== v) {
      modifiedFields.add(k);
    }
    onChange({ ...med, [k]: v, doctor_modified_fields: Array.from(modifiedFields) });
  }

  async function requestAiSuggestion() {
    setSuggesting(true);
    try {
      const res = await rxAiSuggestMed(rxId, {
        med_id: med.med_id,
        brand: med.brand,
        generic: med.generic,
        strength: med.strength,
        form: med.form,
      });
      const sug = res.suggestion || {};
      // Only fill fields the doctor hasn't already set
      const updated = { ...med, ai_suggestion: sug };
      for (const f of FIELDS) {
        if (!med[f.key] && sug[f.key]) updated[f.key] = sug[f.key];
      }
      if (!med.patient_instruction && sug.patient_instruction) {
        updated.patient_instruction = sug.patient_instruction;
      }
      if (!med.precautions && sug.precautions) {
        updated.precautions = sug.precautions;
      }
      onChange(updated);
      toast.success("AI suggestion applied — edit any field freely.");
    } catch (e) {
      toast.error("AI suggestion failed — please fill fields manually.");
    } finally {
      setSuggesting(false);
    }
  }

  const isAiField = (k) => Boolean(med.ai_suggestion?.[k]);
  const isDoctorEdited = (k) => (med.doctor_modified_fields || []).includes(k);

  return (
    <div
      className="rounded-lg border border-border bg-card shadow-sm"
      data-testid={`rx-med-card-${index}`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <div className="font-display text-base font-bold truncate" data-testid={`rx-med-name-${index}`}>
            {med.name || med.brand || med.generic || `Medicine ${index + 1}`}
          </div>
          {med.strength || med.form ? (
            <div className="text-xs text-muted-foreground">
              {med.strength} {med.form ? `· ${med.form}` : ""}
            </div>
          ) : null}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={requestAiSuggestion}
            disabled={suggesting || !rxId}
            data-testid={`rx-med-ai-suggest-${index}`}
          >
            {suggesting ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 mr-1" />}
            AI Suggest
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onRemove}
            data-testid={`rx-med-remove-${index}`}
          >
            <Trash2 className="h-4 w-4 text-muted-foreground" />
          </Button>
        </div>
      </div>

      {/* Fields grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 px-4 py-3">
        {FIELDS.map((f) => {
          const aiHint = isAiField(f.key);
          const edited = isDoctorEdited(f.key);
          return (
            <div key={f.key}>
              <Label className="text-xs flex items-center gap-1 mb-1">
                {f.label}
                {aiHint && !edited ? (
                  <span className="text-primary flex items-center gap-0.5" title="AI suggested">
                    <Sparkles className="h-3 w-3" />
                  </span>
                ) : null}
                {edited ? (
                  <span className="text-emerald-600 flex items-center gap-0.5" title="Doctor edited">
                    <Check className="h-3 w-3" />
                  </span>
                ) : null}
              </Label>
              <Input
                data-testid={`rx-med-${f.key}-${index}`}
                placeholder={f.ph}
                value={med[f.key] || ""}
                onChange={(e) => setField(f.key, e.target.value)}
                className={
                  aiHint && !edited
                    ? "bg-primary/5 border-primary/30"
                    : edited
                    ? "bg-emerald-50/50 border-emerald-200"
                    : ""
                }
              />
            </div>
          );
        })}
      </div>

      {/* Patient instruction + precautions */}
      <div className="px-4 pb-4 space-y-3">
        <div>
          <Label className="text-xs mb-1 flex items-center gap-1">
            Patient Instructions
            {med.ai_suggestion?.patient_instruction && !isDoctorEdited("patient_instruction") ? (
              <Sparkles className="h-3 w-3 text-primary" />
            ) : null}
          </Label>
          <Textarea
            rows={2}
            data-testid={`rx-med-patient_instruction-${index}`}
            placeholder="E.g. Take with a full glass of water."
            value={med.patient_instruction || ""}
            onChange={(e) => setField("patient_instruction", e.target.value)}
            className={med.ai_suggestion?.patient_instruction && !isDoctorEdited("patient_instruction") ? "bg-primary/5 border-primary/30" : ""}
          />
        </div>
        {(med.precautions || med.ai_suggestion?.precautions) ? (
          <div>
            <Label className="text-xs mb-1 flex items-center gap-1">
              Precautions
              {med.ai_suggestion?.precautions && !isDoctorEdited("precautions") ? (
                <Sparkles className="h-3 w-3 text-primary" />
              ) : null}
            </Label>
            <Textarea
              rows={1}
              data-testid={`rx-med-precautions-${index}`}
              placeholder="Optional warning"
              value={med.precautions || ""}
              onChange={(e) => setField("precautions", e.target.value)}
              className={med.ai_suggestion?.precautions && !isDoctorEdited("precautions") ? "bg-amber-50/50 border-amber-200" : ""}
            />
          </div>
        ) : null}
      </div>

      {/* Audit footer */}
      {med.ai_suggestion ? (
        <div className="border-t border-border px-4 py-2 text-[10px] text-muted-foreground flex items-center gap-2">
          <Sparkles className="h-3 w-3 text-primary" />
          Contextual suggestion applied · {(med.doctor_modified_fields || []).length > 0 ?
            <span className="text-emerald-700 font-medium">{med.doctor_modified_fields.length} field(s) doctor-edited</span> :
            "unmodified"}
        </div>
      ) : null}
    </div>
  );
}
