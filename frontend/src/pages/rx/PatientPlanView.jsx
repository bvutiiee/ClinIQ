/**
 * PatientPlanView — patient-friendly medication plan after confirmation.
 * Supports EN + HI toggle. Medicine names/strengths preserved verbatim by backend.
 */
import { useEffect, useState } from "react";
import { Loader2, Sun, Moon, Coffee, Utensils, Clock, Languages } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getPatientPlan } from "@/lib/api";
import { toast } from "sonner";

const LANGS = [
  { code: "en", label: "English" },
  { code: "hi", label: "हिन्दी" },
];

export default function PatientPlanView({ rxId }) {
  const [lang, setLang] = useState("en");
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!rxId) return;
    setLoading(true);
    getPatientPlan(rxId, lang)
      .then((r) => setPlan(r.plan))
      .catch(() => toast.error("Failed to load patient plan"))
      .finally(() => setLoading(false));
  }, [rxId, lang]);

  return (
    <div className="mt-6" data-testid="rx-patient-plan-view">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="font-display text-xl font-bold">Patient Medication Plan</h3>
          <p className="text-xs text-muted-foreground">
            How to take your medicines — plain language
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-md border border-border p-0.5">
          <Languages className="h-4 w-4 mx-2 text-muted-foreground" />
          {LANGS.map((L) => (
            <Button
              key={L.code}
              size="sm"
              variant={lang === L.code ? "default" : "ghost"}
              onClick={() => setLang(L.code)}
              data-testid={`rx-plan-lang-${L.code}`}
            >
              {L.label}
            </Button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-muted-foreground p-8">
          <Loader2 className="h-4 w-4 animate-spin" /> Generating plan…
        </div>
      ) : plan ? (
        <div className="space-y-3">
          {plan.medications?.map((m, i) => (
            <div
              key={i}
              className="rounded-lg border border-border bg-card p-4"
              data-testid={`rx-plan-med-${i}`}
            >
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="font-display text-base font-bold">{m.medicine_display}</div>
              </div>
              {m.purpose_simple ? (
                <div className="text-sm text-muted-foreground italic mb-3">
                  {m.purpose_simple}
                </div>
              ) : null}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                <PlanCell icon={Clock} label={m.timing} />
                <PlanCell icon={Utensils} label={m.food_hint} />
                <PlanCell icon={Sun} label={m.duration_simple} />
                <PlanCell icon={Moon} label={m.instruction_simple} />
              </div>
              {m.precaution_simple ? (
                <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                  ⚠ {m.precaution_simple}
                </div>
              ) : null}
            </div>
          ))}
          {plan.general_instructions ? (
            <div className="rounded-md border border-border bg-secondary/50 p-3 text-sm">
              <b>General:</b> {plan.general_instructions}
            </div>
          ) : null}
          {plan.follow_up_simple ? (
            <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
              <b>Follow-up:</b> {plan.follow_up_simple}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="text-sm text-muted-foreground">No plan available.</div>
      )}
    </div>
  );
}

function PlanCell({ icon: Icon, label }) {
  if (!label) return <div />;
  return (
    <div className="flex items-start gap-2">
      <Icon className="h-4 w-4 mt-0.5 text-primary shrink-0" />
      <span className="text-foreground">{label}</span>
    </div>
  );
}
