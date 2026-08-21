import { useMemo, useState } from "react";
import { ShieldCheck, ArrowRight, ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { ID_TYPES, KIOSK_TIDS } from "@/constants/opd";

export default function StepIdentity({ onBack, onDone }) {
  const [idType, setIdType] = useState("aadhaar");
  const [idNumber, setIdNumber] = useState("");
  const cfg = useMemo(() => ID_TYPES.find(t => t.value === idType), [idType]);

  function submit() {
    const trimmed = idNumber.replace(/[\s-]/g, "");
    if (idType === "aadhaar" && !/^\d{12}$/.test(trimmed)) {
      toast.error("Aadhaar must be exactly 12 digits");
      return;
    }
    if (idType === "passport" && !/^[A-Za-z][0-9]{7}$/.test(trimmed)) {
      toast.error("Passport must be 1 letter + 7 digits (e.g. A1234567)");
      return;
    }
    if (idType === "voter" && !/^[A-Za-z]{3}[0-9]{7}$/.test(trimmed)) {
      toast.error("Voter ID must be 3 letters + 7 digits (e.g. ABC1234567)");
      return;
    }
    onDone({ id_type: idType, id_number: trimmed });
  }

  return (
    <div className="max-w-xl mx-auto text-center space-y-8 py-8">
      <div>
        <div className="w-14 h-14 mx-auto rounded-full bg-[hsl(163_30%_92%)] flex items-center justify-center mb-4">
          <ShieldCheck className="w-6 h-6 text-[hsl(163_38%_18%)]" />
        </div>
        <h2 className="font-display text-3xl font-extrabold tracking-tight">Prove your identity</h2>
        <p className="text-muted-foreground mt-2 text-base">
          Aadhaar preferred. We only store the last 4 digits — the rest is hashed.
        </p>
      </div>

      <div className="space-y-4 text-left">
        <div>
          <Label className="text-sm mb-1.5 block">ID type</Label>
          <Select value={idType} onValueChange={setIdType}>
            <SelectTrigger data-testid={KIOSK_TIDS.idTypeSelect} className="h-12">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ID_TYPES.map(t => (
                <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-sm mb-1.5 block">{cfg?.label} number</Label>
          <Input
            data-testid={KIOSK_TIDS.idNumberInput}
            placeholder={cfg?.placeholder}
            value={idNumber}
            onChange={(e) => setIdNumber(e.target.value)}
            className="h-12 text-lg font-mono-clin tracking-widest"
            autoFocus
          />
          <div className="text-xs text-muted-foreground mt-1.5">{cfg?.hint}</div>
        </div>
        <div className="rounded-md bg-[hsl(163_30%_96%)] border border-[hsl(163_30%_88%)] px-3 py-2.5 text-xs text-[hsl(163_38%_18%)] leading-relaxed">
          Your ID is <b>never displayed</b> after this step. Only the last 4 digits are kept for reception verification.
        </div>
      </div>

      <div className="flex gap-2">
        <Button variant="outline" className="rounded-full" onClick={onBack} data-testid={KIOSK_TIDS.stepBackBtn}>
          <ArrowLeft className="w-4 h-4" /> Back
        </Button>
        <Button className="flex-1 rounded-full h-12" onClick={submit} data-testid={KIOSK_TIDS.idNextBtn}>
          Continue <ArrowRight className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}
