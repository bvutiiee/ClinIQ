import { useState } from "react";
import { Phone, Loader2, ArrowRight, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { opdSendOtp, opdVerifyOtp } from "@/lib/api";
import { KIOSK_TIDS } from "@/constants/opd";

export default function StepPhone({ onDone }) {
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [devOtp, setDevOtp] = useState("");   // shown only in mock mode
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [canonPhone, setCanonPhone] = useState("");

  async function send() {
    if (!phone || phone.replace(/\D/g, "").length < 10) {
      toast.error("Enter a valid 10-digit phone number");
      return;
    }
    setSending(true);
    try {
      const r = await opdSendOtp(phone);
      setOtpSent(true);
      setCanonPhone(r.phone);
      if (r.dev_otp) {
        setDevOtp(r.dev_otp);
        toast.success(`OTP sent (dev mode): ${r.dev_otp}`);
      } else {
        toast.success(`OTP sent to ${r.phone}`);
      }
    } catch (e) {
      toast.error("Could not send OTP", { description: e?.response?.data?.detail || e.message });
    } finally {
      setSending(false);
    }
  }

  async function verify() {
    if (otp.length < 6) {
      toast.error("Enter the 6-digit code");
      return;
    }
    setVerifying(true);
    try {
      const r = await opdVerifyOtp(canonPhone, otp);
      toast.success("Phone verified ✓");
      onDone({ phone: r.phone, verify_token: r.verify_token });
    } catch (e) {
      toast.error("Verification failed", { description: e?.response?.data?.detail || e.message });
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div className="max-w-xl mx-auto text-center space-y-8 py-8">
      <div>
        <div className="w-14 h-14 mx-auto rounded-full bg-[hsl(163_30%_92%)] flex items-center justify-center mb-4">
          <Phone className="w-6 h-6 text-[hsl(163_38%_18%)]" />
        </div>
        <h2 className="font-display text-3xl font-extrabold tracking-tight">Verify your mobile</h2>
        <p className="text-muted-foreground mt-2 text-base">
          We'll SMS you a 6-digit code to confirm this is your number.
        </p>
      </div>

      {!otpSent ? (
        <div className="space-y-4">
          <div className="text-left">
            <Label htmlFor="phone" className="text-sm mb-1.5 block">Mobile number</Label>
            <div className="flex gap-2">
              <div className="px-3 flex items-center rounded-md border border-border bg-[hsl(40_15%_96%)] text-sm text-muted-foreground font-mono-clin">
                +91
              </div>
              <Input
                id="phone"
                data-testid={KIOSK_TIDS.phoneInput}
                type="tel"
                inputMode="numeric"
                placeholder="98765 43210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="flex-1 h-12 text-lg"
                autoFocus
              />
            </div>
          </div>
          <Button
            size="lg"
            className="w-full rounded-full h-12 text-base"
            onClick={send}
            disabled={sending}
            data-testid={KIOSK_TIDS.phoneSendOtp}
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <>Send OTP <ArrowRight className="w-4 h-4" /></>}
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="text-sm text-muted-foreground">
            Code sent to <span className="font-semibold text-foreground">{canonPhone}</span>
          </div>
          {devOtp && (
            <div
              data-testid={KIOSK_TIDS.phoneDevHint}
              className="text-xs font-mono-clin bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2 rounded-md"
            >
              <span className="font-semibold">DEV mode</span> — OTP: <span className="tracking-widest">{devOtp}</span>
            </div>
          )}
          <div className="flex justify-center">
            <InputOTP
              maxLength={6}
              value={otp}
              onChange={setOtp}
              data-testid={KIOSK_TIDS.phoneOtpInput}
            >
              <InputOTPGroup>
                {[0, 1, 2, 3, 4, 5].map(i => (
                  <InputOTPSlot key={i} index={i} className="w-11 h-12 text-lg" />
                ))}
              </InputOTPGroup>
            </InputOTP>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="rounded-full"
              onClick={() => { setOtpSent(false); setOtp(""); setDevOtp(""); }}
              data-testid={KIOSK_TIDS.phoneResendOtp}
            >
              <RotateCw className="w-4 h-4" /> Resend
            </Button>
            <Button
              className="flex-1 rounded-full h-12"
              onClick={verify}
              disabled={verifying || otp.length < 6}
              data-testid={KIOSK_TIDS.phoneVerifyOtp}
            >
              {verifying ? <Loader2 className="w-4 h-4 animate-spin" /> : <>Verify <ArrowRight className="w-4 h-4" /></>}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
