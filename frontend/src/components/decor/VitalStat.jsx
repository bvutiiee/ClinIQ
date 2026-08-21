/**
 * Vitals-style number tile: big mono numeric + tiny label + unit.
 * Mimics a bedside hospital monitor display.
 *
 *   <VitalStat label="OPD queue" value={12} unit="waiting" trend="+3" tone="mint" icon={Users} />
 */
import LiveDot from "./LiveDot";

const TONES = {
  mint:   { fg: "hsl(163 38% 18%)", bg: "hsl(163 30% 92%)",   dot: "hsl(163 55% 40%)" },
  coral:  { fg: "hsl(10 55% 30%)",  bg: "hsl(10 45% 94%)",    dot: "hsl(10 60% 55%)"  },
  amber:  { fg: "hsl(30 55% 28%)",  bg: "hsl(35 65% 92%)",    dot: "hsl(35 75% 55%)"  },
  slate:  { fg: "hsl(220 20% 25%)", bg: "hsl(220 15% 94%)",   dot: "hsl(220 25% 55%)" },
};

export default function VitalStat({
  label, value, unit, trend, icon: Icon, tone = "mint",
  live = false, className = "", "data-testid": testId,
}) {
  const t = TONES[tone] || TONES.mint;
  return (
    <div
      data-testid={testId}
      className={"vital-tile " + className}
      style={{
        background: "#fff",
        border: "1px solid hsl(30 15% 88%)",
        borderRadius: 14,
        padding: "14px 16px",
        position: "relative",
        overflow: "hidden",
      }}
    >
      {/* Corner accent bar */}
      <div
        style={{
          position: "absolute", top: 0, left: 0, bottom: 0, width: 3,
          background: t.dot, opacity: 0.85,
        }}
      />
      {/* Icon chip */}
      {Icon && (
        <div className="flex items-center justify-between">
          <div
            style={{
              width: 30, height: 30, borderRadius: 8,
              background: t.bg, color: t.fg,
              display: "flex", alignItems: "center", justifyContent: "center",
            }}
          >
            <Icon style={{ width: 15, height: 15 }} />
          </div>
          {live && <LiveDot color={t.dot} />}
        </div>
      )}
      <div
        className="font-mono-clin"
        style={{ fontSize: 10, letterSpacing: "0.18em", textTransform: "uppercase", color: "hsl(220 10% 45%)", marginTop: Icon ? 10 : 0 }}
      >
        {label}
      </div>
      <div
        className="font-display"
        style={{
          fontWeight: 800, fontSize: 32, lineHeight: 1,
          color: t.fg, letterSpacing: "-0.02em",
          marginTop: 4,
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {value}
        {unit && (
          <span style={{ fontSize: 11, opacity: 0.6, marginLeft: 6, letterSpacing: 0, fontWeight: 600 }}>
            {unit}
          </span>
        )}
      </div>
      {trend && (
        <div className="font-mono-clin" style={{ fontSize: 10, color: "hsl(220 10% 55%)", marginTop: 4 }}>
          {trend}
        </div>
      )}
    </div>
  );
}
