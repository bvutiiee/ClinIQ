import { useState } from "react";
import { Camera, ArrowRight, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import LivenessCheck from "../components/LivenessCheck";
import { KIOSK_TIDS } from "@/constants/opd";

export default function StepSelfie({ onBack, onDone }) {
  const [passed, setPassed] = useState(false);
  const [details, setDetails] = useState(null);

  return (
    <div className="max-w-2xl mx-auto text-center space-y-6 py-8">
      <div>
        <div className="w-14 h-14 mx-auto rounded-full bg-[hsl(163_30%_92%)] flex items-center justify-center mb-4">
          <Camera className="w-6 h-6 text-[hsl(163_38%_18%)]" />
        </div>
        <h2 className="font-display text-3xl font-extrabold tracking-tight">Are you human?</h2>
        <p className="text-muted-foreground mt-2 text-base">
          Look at the camera and blink twice naturally — this proves you're not a photo.
        </p>
      </div>

      <LivenessCheck
        onPass={(d) => { setPassed(true); setDetails(d); }}
        onFail={() => { setPassed(false); setDetails(null); }}
      />

      <div className="flex gap-2 justify-center mt-6">
        <Button variant="outline" className="rounded-full" onClick={onBack} data-testid={KIOSK_TIDS.stepBackBtn}>
          <ArrowLeft className="w-4 h-4" /> Back
        </Button>
        <Button
          className="rounded-full h-12 px-8"
          disabled={!passed}
          onClick={() => onDone({ liveness_passed: true, liveness_details: details || {} })}
          data-testid={KIOSK_TIDS.selfieNext}
        >
          Continue <ArrowRight className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}
