import { WEEK_DAYS } from "@/constants/admin";

/**
 * Small SMTWTFS pill row — the schedule visualization from the reference.
 * Days on the schedule are filled with the mint colour; off-days are muted.
 */
export default function SchedulePills({ schedule, size = 22, className = "" }) {
  return (
    <div className={"inline-flex gap-1 " + className} title="Weekly on-duty">
      {WEEK_DAYS.map(d => {
        const on = schedule?.[d.key]?.on;
        return (
          <span
            key={d.key}
            className="inline-flex items-center justify-center rounded-full text-[10px] font-mono-clin font-semibold"
            style={{
              width: size, height: size,
              background: on ? "hsl(163 38% 18%)" : "hsl(30 15% 92%)",
              color: on ? "#fff" : "hsl(220 10% 55%)",
              border: on ? "1px solid hsl(163 38% 18%)" : "1px solid hsl(30 15% 86%)",
            }}
          >
            {d.short}
          </span>
        );
      })}
    </div>
  );
}
