import { forwardRef } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Activity } from "lucide-react";
import { DEPARTMENTS } from "@/constants/opd";

/**
 * Printable thermal-receipt card (58-80mm wide).
 * Sized for 80mm paper (~302px @ 96dpi). Uses only high-contrast black/white
 * strokes so cheap kiosk thermal printers reproduce it cleanly.
 *
 * Wrapped in a `.thermal-print-root` class so the print stylesheet (in App.css)
 * can hide everything else on the page and blow this up to full paper width.
 */
const ThermalReceipt = forwardRef(function ThermalReceipt({ registration }, ref) {
  if (!registration) return null;

  // QR encodes a public status URL — patient scans on their phone to check
  // queue position without needing to talk to the receptionist.
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const statusUrl = `${origin}/opd/status/${registration.id}`;

  const depLabel =
    DEPARTMENTS.find(d => d.value === registration.department)?.label ||
    registration.department ||
    "General";

  const created = new Date(registration.created_at);
  const dateStr = created.toLocaleDateString(undefined, {
    day: "2-digit", month: "short", year: "numeric",
  });
  const timeStr = created.toLocaleTimeString(undefined, {
    hour: "2-digit", minute: "2-digit",
  });

  return (
    <div ref={ref} className="thermal-print-root">
      <div className="thermal-receipt">
        {/* Header */}
        <div className="thermal-header">
          <div className="thermal-brand">
            <Activity className="thermal-logo" />
            <div>
              <div className="thermal-brand-name">CliniQ</div>
              <div className="thermal-brand-sub">OPD QUEUE TOKEN</div>
            </div>
          </div>
          <div className="thermal-dashed" />
        </div>

        {/* Token block — the star of the receipt */}
        <div className="thermal-token">
          <div className="thermal-label">TOKEN</div>
          <div className="thermal-token-number">
            {registration.token_display || registration.token_number}
          </div>
          <div className="thermal-token-dept">{depLabel}</div>
        </div>

        <div className="thermal-dashed" />

        {/* Patient block */}
        <div className="thermal-kv">
          <span>Patient</span>
          <b>{registration.name}</b>
        </div>
        <div className="thermal-kv">
          <span>Phone</span>
          <b>{maskPhone(registration.phone)}</b>
        </div>
        <div className="thermal-kv">
          <span>ID</span>
          <b>{(registration.id_type || "").toUpperCase()} · {registration.id_masked || `xxxx-${registration.id_last4}`}</b>
        </div>
        <div className="thermal-kv">
          <span>Complaint</span>
          <b className="thermal-complaint">{registration.complaint}</b>
        </div>

        <div className="thermal-dashed" />

        {/* QR */}
        <div className="thermal-qr-wrap">
          <QRCodeSVG
            value={statusUrl}
            size={140}
            level="M"
            includeMargin={false}
            bgColor="#ffffff"
            fgColor="#000000"
          />
          <div className="thermal-qr-caption">
            Scan to check your queue position
          </div>
          <div className="thermal-qr-url">{prettyUrl(statusUrl)}</div>
        </div>

        <div className="thermal-dashed" />

        {/* Footer */}
        <div className="thermal-footer">
          <div className="thermal-kv-small">
            <span>Date</span><b>{dateStr}</b>
          </div>
          <div className="thermal-kv-small">
            <span>Time</span><b>{timeStr}</b>
          </div>
          <div className="thermal-thankyou">
            Keep this receipt until your consultation.
            <br/>
            Please have a seat — you'll be called by token.
          </div>
        </div>

        <div className="thermal-tearline">
          — — — — — — — — — — — — — — — — —
        </div>
      </div>
    </div>
  );
});

// Show only the last 4 digits of the phone
function maskPhone(p) {
  if (!p) return "";
  const digits = p.replace(/\D/g, "");
  if (digits.length <= 4) return p;
  return `${p.slice(0, -digits.length + 2)}XXXXX${digits.slice(-4)}`;
}

// Strip protocol for readable small URL
function prettyUrl(u) {
  return (u || "").replace(/^https?:\/\//, "");
}

export default ThermalReceipt;
