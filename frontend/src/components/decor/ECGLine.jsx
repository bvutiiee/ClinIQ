/**
 * ECG (electrocardiogram) waveform line.
 * A subtle, decorative pulse trace used across CliniQ surfaces to signal
 * "live", "monitored" or just "healthcare product, not a blog".
 *
 * Renders an inline SVG that stretches to its container width.
 * If `animated` is true, the trace slides horizontally like a real
 * cardiac monitor.
 */
export default function ECGLine({
  className = "",
  color = "currentColor",
  strokeWidth = 1.5,
  animated = false,
  height = 32,
  opacity = 0.85,
}) {
  // A tileable pulse pattern — flat baseline, small P wave, big QRS spike, T wave.
  // Width 240 lets it repeat cleanly when embedded in wider surfaces.
  const pulsePath =
    "M0 16 " +
    "L20 16 " +
    "Q24 16 26 14 T30 16 " +           // P wave (tiny bump)
    "L40 16 " +
    "L42 22 L44 6 L46 24 L48 16 " +    // QRS spike
    "L60 16 " +
    "Q68 16 72 12 T80 16 " +           // T wave
    "L120 16";

  return (
    <svg
      viewBox="0 0 240 32"
      preserveAspectRatio="none"
      className={className}
      style={{ height, width: "100%", opacity, display: "block" }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="ecg-fade" x1="0" x2="1">
          <stop offset="0%"   stopColor={color} stopOpacity="0" />
          <stop offset="15%"  stopColor={color} stopOpacity="1" />
          <stop offset="85%"  stopColor={color} stopOpacity="1" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <g>
        <path d={pulsePath}                fill="none" stroke="url(#ecg-fade)" strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="round" />
        <path d={pulsePath} transform="translate(120,0)" fill="none" stroke="url(#ecg-fade)" strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="round" />
      </g>
      {animated && (
        <animateTransform
          attributeName="transform"
          type="translate"
          from="0 0" to="-120 0"
          dur="4s" repeatCount="indefinite"
        />
      )}
    </svg>
  );
}
