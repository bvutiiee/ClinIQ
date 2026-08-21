import { KIOSK_TIDS } from "@/constants/opd";

const STEPS = [
  { key: "phone",       label: "Phone" },
  { key: "identity",    label: "ID" },
  { key: "selfie",      label: "Selfie" },
  { key: "demo",        label: "Details" },
  { key: "complaint",   label: "Complaint" },
  { key: "done",        label: "Token" },
];

export default function StepProgress({ current }) {
  const idx = Math.max(0, STEPS.findIndex(s => s.key === current));
  const pct = ((idx) / (STEPS.length - 1)) * 100;
  return (
    <div className="w-full max-w-3xl mx-auto" data-testid={KIOSK_TIDS.progressBar}>
      <div className="flex justify-between text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground mb-2">
        {STEPS.map((s, i) => (
          <span key={s.key} className={i <= idx ? "text-[hsl(163_38%_18%)] font-semibold" : ""}>
            {s.label}
          </span>
        ))}
      </div>
      <div className="h-1.5 rounded-full bg-[hsl(40_15%_90%)] overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, background: "hsl(163 38% 18%)" }}
        />
      </div>
    </div>
  );
}

export { STEPS };
