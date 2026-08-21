/**
 * Live status "LED" — a pulsing dot used to signal an active or live surface.
 * Sized like a tiny hardware indicator light. Not the browser default focus ring.
 */
export default function LiveDot({ color = "hsl(163 55% 40%)", size = 6, className = "" }) {
  return (
    <span
      className={"live-dot " + className}
      style={{
        display: "inline-block",
        width: size, height: size,
        borderRadius: "999px",
        background: color,
        boxShadow: `0 0 0 2px ${color}22, 0 0 8px ${color}66`,
        position: "relative",
      }}
      aria-hidden="true"
    >
      <span
        style={{
          position: "absolute", inset: 0,
          borderRadius: "999px",
          background: color,
          opacity: 0.35,
          animation: "live-dot-pulse 1.8s ease-in-out infinite",
        }}
      />
    </span>
  );
}
