import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Printer, RotateCw, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import ThermalReceipt from "@/pages/opd/ThermalReceipt";
import { KIOSK_TIDS } from "@/constants/opd";

export default function StepConfirmation({ registration, onReset }) {
  const [count, setCount] = useState(30);
  const receiptRef = useRef(null);

  useEffect(() => {
    if (count <= 0) { onReset?.(); return; }
    const t = setTimeout(() => setCount(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [count, onReset]);

  // Auto-trigger print once on mount so the kiosk thermal printer fires
  // immediately (browsers block silent print, so we still open the dialog).
  useEffect(() => {
    if (!registration) return;
    const t = setTimeout(() => {
      try { window.print(); } catch { /* ignore */ }
    }, 800);
    return () => clearTimeout(t);
  }, [registration]);

  if (!registration) return null;

  return (
    <div className="max-w-2xl mx-auto text-center space-y-6 py-6">
      <div className="w-14 h-14 mx-auto rounded-full bg-emerald-100 flex items-center justify-center no-print">
        <CheckCircle2 className="w-7 h-7 text-emerald-700" />
      </div>

      <div className="no-print">
        <h2 className="font-display text-3xl font-extrabold tracking-tight">You're registered!</h2>
        <p className="text-muted-foreground mt-2">
          Please tear off your receipt and have a seat — your token will be called soon.
        </p>
      </div>

      <ThermalReceipt ref={receiptRef} registration={registration} />

      <div className="flex flex-wrap gap-2 justify-center pt-2 no-print">
        <Button
          onClick={() => window.print()}
          variant="outline"
          className="rounded-full"
          data-testid="kiosk-print-receipt"
        >
          <Printer className="w-4 h-4" /> Print receipt
        </Button>
        <Button
          onClick={onReset}
          className="rounded-full"
          data-testid={KIOSK_TIDS.tokenDone}
        >
          <RotateCw className="w-4 h-4" /> Done — next patient ({count}s)
        </Button>
      </div>
    </div>
  );
}
