import { useState } from "react";
import { Stethoscope, ArrowLeft, Loader2, Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { DEPARTMENTS, KIOSK_TIDS } from "@/constants/opd";

export default function StepComplaint({ onBack, onSubmit, submitting }) {
  const [complaint, setComplaint] = useState("");
  const [department, setDepartment] = useState("general");

  function submit() {
    if (complaint.trim().length < 4) {
      toast.error("Please describe your symptoms briefly");
      return;
    }
    onSubmit({ complaint: complaint.trim(), department });
  }

  return (
    <div className="max-w-xl mx-auto space-y-6 py-8">
      <div className="text-center">
        <div className="w-14 h-14 mx-auto rounded-full bg-[hsl(163_30%_92%)] flex items-center justify-center mb-4">
          <Stethoscope className="w-6 h-6 text-[hsl(163_38%_18%)]" />
        </div>
        <h2 className="font-display text-3xl font-extrabold tracking-tight">Why are you here today?</h2>
        <p className="text-muted-foreground mt-2 text-base">
          A short description helps route you to the right doctor.
        </p>
      </div>

      <div className="space-y-4">
        <div>
          <Label className="text-sm mb-1.5 block">Department</Label>
          <Select value={department} onValueChange={setDepartment}>
            <SelectTrigger data-testid={KIOSK_TIDS.complaintDeptSelect} className="h-12">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DEPARTMENTS.map(d => (
                <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-sm mb-1.5 block">Chief complaint / symptoms</Label>
          <Textarea
            data-testid={KIOSK_TIDS.complaintInput}
            value={complaint}
            onChange={e => setComplaint(e.target.value)}
            className="min-h-[120px] text-base"
            placeholder="e.g. Chest pain since morning, breathlessness while climbing stairs"
            autoFocus
          />
          <div className="text-xs text-muted-foreground mt-1.5">
            The doctor will confirm symptoms during your consultation.
          </div>
        </div>
      </div>

      <div className="flex gap-2">
        <Button variant="outline" className="rounded-full" onClick={onBack} disabled={submitting} data-testid={KIOSK_TIDS.stepBackBtn}>
          <ArrowLeft className="w-4 h-4" /> Back
        </Button>
        <Button
          className="flex-1 rounded-full h-12"
          onClick={submit}
          disabled={submitting}
          data-testid={KIOSK_TIDS.complaintSubmit}
        >
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <>Get my token <Check className="w-4 h-4" /></>}
        </Button>
      </div>
    </div>
  );
}
