import { useState } from "react";
import { User, ArrowRight, ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { GENDERS, KIOSK_TIDS } from "@/constants/opd";

export default function StepDemographics({ onBack, onDone }) {
  const [name, setName] = useState("");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState("");
  const [address, setAddress] = useState("");

  function submit() {
    if (name.trim().length < 2) { toast.error("Please enter your full name"); return; }
    if (!address.trim())        { toast.error("Please enter your address"); return; }
    onDone({ name: name.trim(), dob: dob || null, gender: gender || null, address: address.trim() });
  }

  return (
    <div className="max-w-xl mx-auto space-y-6 py-8">
      <div className="text-center">
        <div className="w-14 h-14 mx-auto rounded-full bg-[hsl(163_30%_92%)] flex items-center justify-center mb-4">
          <User className="w-6 h-6 text-[hsl(163_38%_18%)]" />
        </div>
        <h2 className="font-display text-3xl font-extrabold tracking-tight">Your details</h2>
        <p className="text-muted-foreground mt-2 text-base">
          Basic info the doctor will need at the consultation.
        </p>
      </div>

      <div className="space-y-4">
        <div>
          <Label className="text-sm mb-1.5 block">Full name (as per ID)</Label>
          <Input
            data-testid={KIOSK_TIDS.demoNameInput}
            value={name}
            onChange={e => setName(e.target.value)}
            className="h-12 text-base"
            placeholder="Ramesh Kumar"
            autoFocus
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label className="text-sm mb-1.5 block">Date of birth</Label>
            <Input
              type="date"
              data-testid={KIOSK_TIDS.demoDobInput}
              value={dob}
              onChange={e => setDob(e.target.value)}
              className="h-12"
              max={new Date().toISOString().slice(0, 10)}
            />
          </div>
          <div>
            <Label className="text-sm mb-1.5 block">Gender</Label>
            <Select value={gender} onValueChange={setGender}>
              <SelectTrigger data-testid={KIOSK_TIDS.demoGenderSelect} className="h-12">
                <SelectValue placeholder="Select" />
              </SelectTrigger>
              <SelectContent>
                {GENDERS.map(g => <SelectItem key={g.value} value={g.value}>{g.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div>
          <Label className="text-sm mb-1.5 block">Address</Label>
          <Textarea
            data-testid={KIOSK_TIDS.demoAddressInput}
            value={address}
            onChange={e => setAddress(e.target.value)}
            className="min-h-[80px] text-base"
            placeholder="House / Street, City, PIN"
          />
        </div>
      </div>

      <div className="flex gap-2">
        <Button variant="outline" className="rounded-full" onClick={onBack} data-testid={KIOSK_TIDS.stepBackBtn}>
          <ArrowLeft className="w-4 h-4" /> Back
        </Button>
        <Button className="flex-1 rounded-full h-12" onClick={submit} data-testid={KIOSK_TIDS.demoNextBtn}>
          Continue <ArrowRight className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}
