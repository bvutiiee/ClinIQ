import { useEffect, useState } from "react";
import {
  Share2, Copy, Check, Loader2, MessageSquare, X, ExternalLink, ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { portalCreateInvite } from "@/lib/api";

const TTL_OPTIONS = [
  { value: 24,  label: "24 hours" },
  { value: 72,  label: "3 days" },
  { value: 168, label: "1 week" },
  { value: 720, label: "30 days" },
];

/**
 * "Share with patient" — doctor-facing dialog.
 * Props:
 *   trigger:     Optional custom trigger (a Button). Default: outline Share pill.
 *   sessionId, prescriptionId, patientId, defaultPhone: at least ONE of the
 *   {sessionId, prescriptionId, patientId} must be provided. Server infers
 *   patient from whichever is present.
 *   testIdSuffix: appended to data-testids for uniqueness on pages that render
 *   multiple share buttons.
 */
export default function SharePatientLinkDialog({
  trigger,
  sessionId,
  prescriptionId,
  patientId,
  defaultPhone = "",
  testIdSuffix = "",
}) {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState(defaultPhone || "");
  const [ttl, setTtl] = useState(72);
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState(null);
  const [copied, setCopied] = useState(false);

  const tid = (base) => `${base}${testIdSuffix ? "-" + testIdSuffix : ""}`;

  useEffect(() => { if (open) setPhone(defaultPhone || ""); }, [open, defaultPhone]);

  async function create() {
    if (!sessionId && !prescriptionId && !patientId) {
      toast.error("Nothing to share — no patient context available");
      return;
    }
    setBusy(true);
    try {
      const r = await portalCreateInvite({
        session_id: sessionId, prescription_id: prescriptionId, patient_id: patientId,
        phone: phone || undefined, ttl_hours: Number(ttl),
      });
      setInvite(r);
      if (r.mock_mode) {
        toast.success("Link ready — copy & share (Twilio is in MOCK mode)");
      } else if (r.sms_status === "twilio_sent") {
        toast.success(`SMS sent to ${r.phone}`);
      } else {
        toast.warning("Link created, but SMS delivery failed", {
          description: r.sms_status,
        });
      }
    } catch (e) {
      toast.error("Could not create invite", {
        description: e?.response?.data?.detail || e.message,
      });
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!invite?.url) return;
    await navigator.clipboard.writeText(invite.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
    toast.success("Link copied");
  }

  function close() {
    setOpen(false);
    // Preserve the last invite so re-opening shows the previous link;
    // reset only if the user creates a new one.
  }

  return (
    <>
      <div onClick={() => setOpen(true)} className="inline-block">
        {trigger || (
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            data-testid={tid("share-patient-link-btn")}
          >
            <Share2 className="w-3.5 h-3.5" /> Share with patient
          </Button>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md" data-testid={tid("share-dialog")}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Share2 className="w-4 h-4" /> Share with patient
            </DialogTitle>
            <DialogDescription>
              Create a short-lived, revocable link. The patient opens it on their phone —
              no account, no password. Only this patient's records are visible.
            </DialogDescription>
          </DialogHeader>

          {!invite ? (
            <div className="space-y-4 py-2">
              <div className="rounded-md bg-[hsl(163_30%_96%)] border border-[hsl(163_30%_88%)] px-3 py-2.5 text-xs text-[hsl(163_38%_18%)] leading-relaxed flex gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Patient gets a private link — <b>no login</b>. It expires and
                  can be revoked. Only this patient's records are visible.
                </span>
              </div>
              <div>
                <Label className="text-sm mb-1.5 block">Patient's mobile (optional)</Label>
                <Input
                  data-testid={tid("share-phone-input")}
                  placeholder="+91 98765 43210"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  className="h-10"
                />
                <div className="text-[11px] text-muted-foreground mt-1">
                  If provided, an SMS is sent. Otherwise you can copy the link and share manually.
                </div>
              </div>
              <div>
                <Label className="text-sm mb-1.5 block">Link expires in</Label>
                <Select value={String(ttl)} onValueChange={(v) => setTtl(Number(v))}>
                  <SelectTrigger data-testid={tid("share-ttl-select")} className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TTL_OPTIONS.map(o => (
                      <SelectItem key={o.value} value={String(o.value)}>{o.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <DialogFooter className="pt-2 gap-2">
                <Button variant="outline" onClick={close} data-testid={tid("share-cancel")}>Cancel</Button>
                <Button onClick={create} disabled={busy} data-testid={tid("share-create-btn")}>
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <><MessageSquare className="w-4 h-4" /> Create & Send</>}
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <div className="space-y-4 py-2">
              <div className="text-xs text-muted-foreground">
                Expires <span className="font-mono-clin">{new Date(invite.expires_at).toLocaleString()}</span>
              </div>
              <div className="flex gap-2 items-center">
                <Input
                  readOnly
                  value={invite.url}
                  className="font-mono-clin text-xs h-10"
                  data-testid={tid("share-link-input")}
                  onFocus={e => e.target.select()}
                />
                <Button size="sm" onClick={copy} data-testid={tid("share-copy-btn")}>
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </Button>
              </div>
              <div className="text-xs">
                {invite.mock_mode ? (
                  <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5">
                    ⚠ MOCK — Twilio not configured, no SMS sent
                  </span>
                ) : invite.sms_status === "twilio_sent" ? (
                  <span className="inline-flex items-center gap-1 text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5">
                    ✓ SMS delivered to {invite.phone}
                  </span>
                ) : (
                  <span className="text-red-700">{invite.sms_status}</span>
                )}
              </div>
              <div className="flex gap-2 pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => window.open(invite.url, "_blank")}
                  data-testid={tid("share-open-btn")}
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open preview
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setInvite(null)}
                  data-testid={tid("share-new-btn")}
                >
                  <X className="w-3.5 h-3.5" /> Create another
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
