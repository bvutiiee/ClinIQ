import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft, Plus, Printer, Save, Trash2, Loader2, FileText, Pill,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  createPrescription, getPrescription, prescriptionPdfUrl, updatePrescription,
} from "@/lib/api";
import { SESSION_TIDS } from "@/constants/testIds";

const emptyMed = () => ({ name: "", dose: "", frequency: "", duration: "", note: "" });

export default function PrescriptionEditor() {
  const { rid } = useParams();
  const nav = useNavigate();
  const isNew = !rid || rid === "new";
  const [rx, setRx] = useState(null);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isNew) {
      setRx({
        id: "",
        session_id: null,
        patient_name: "",
        doctor_name: "Dr.",
        clinic_name: "CliniQ Clinic",
        diagnosis: "",
        meds: [emptyMed()],
        instructions: "",
        follow_up: "",
      });
      setLoading(false);
      return;
    }
    getPrescription(rid).then((r) => {
      // Ensure at least one blank med row so the UI feels editable
      if (!r.meds || r.meds.length === 0) r.meds = [emptyMed()];
      setRx(r);
    }).catch(() => toast.error("Prescription not found"))
      .finally(() => setLoading(false));
  }, [rid, isNew]);

  function setField(k, v) { setRx((x) => ({ ...x, [k]: v })); }
  function setMed(i, k, v) {
    setRx((x) => {
      const meds = [...(x.meds || [])];
      meds[i] = { ...meds[i], [k]: v };
      return { ...x, meds };
    });
  }
  function addMed() { setRx((x) => ({ ...x, meds: [...(x.meds || []), emptyMed()] })); }
  function removeMed(i) {
    setRx((x) => {
      const meds = [...(x.meds || [])];
      meds.splice(i, 1);
      return { ...x, meds: meds.length ? meds : [emptyMed()] };
    });
  }

  async function handleSave() {
    if (!rx.patient_name.trim()) {
      toast.error("Patient name is required");
      return;
    }
    setSaving(true);
    const meds = (rx.meds || []).filter((m) => (m.name || "").trim());
    if (meds.length === 0) {
      toast.error("At least one medication is required");
      setSaving(false);
      return;
    }
    try {
      if (isNew) {
        const created = await createPrescription({
          ...rx, meds,
        });
        toast.success("Prescription created — opening workspace…");
        nav(`/prescriptions/${created.id}/workspace`, { replace: true });
      } else {
        const updated = await updatePrescription(rx.id, {
          patient_name: rx.patient_name,
          doctor_name: rx.doctor_name,
          clinic_name: rx.clinic_name,
          diagnosis: rx.diagnosis,
          meds,
          instructions: rx.instructions,
          follow_up: rx.follow_up,
        });
        setRx(updated);
        toast.success("Prescription updated");
      }
    } catch (e) {
      toast.error("Save failed", { description: e?.response?.data?.detail || e?.message });
    } finally { setSaving(false); }
  }

  if (loading || !rx) {
    return (
      <div className="max-w-[1200px] mx-auto px-6 py-16 text-center">
        <Loader2 className="w-5 h-5 mx-auto animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div data-testid={SESSION_TIDS.prescriptionEditor} className="max-w-[1200px] mx-auto px-6 py-8">
      {!isNew && (
        <div className="mb-4 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-sm">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-bold">✨</span>
            <span>
              <b>New:</b> Context-Aware Prescription Workspace — AI suggests, you decide.
            </span>
          </div>
          <Link to={`/prescriptions/${rx.id}/workspace`}>
            <Button size="sm" data-testid="rx-open-workspace-btn">Open in Rx Workspace →</Button>
          </Link>
        </div>
      )}
      <div className="flex items-start gap-4 mb-6 flex-wrap">
        <Link to="/prescriptions" className="mt-2 text-muted-foreground hover:text-primary transition-colors">
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight leading-tight flex items-center gap-2">
            <Pill className="w-5 h-5" />
            {isNew ? "New Prescription" : "Prescription"}
          </h1>
          <div className="text-xs font-mono-clin text-muted-foreground mt-1">
            {isNew ? "Fill the details and save" : `Rx ${rx.id} · updated ${rx.updated_at ? new Date(rx.updated_at).toLocaleString() : "—"}`}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {!isNew && (
            <a href={prescriptionPdfUrl(rx.id)} target="_blank" rel="noopener noreferrer" data-testid={SESSION_TIDS.printPrescriptionBtn}>
              <Button variant="outline" className="rounded-full">
                <Printer className="w-4 h-4" /> Print / PDF
              </Button>
            </a>
          )}
          <Button
            onClick={handleSave}
            disabled={saving}
            data-testid={SESSION_TIDS.savePrescriptionBtn}
            className="rounded-full"
          >
            <Save className="w-4 h-4" /> {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel title="Patient & Diagnosis" icon={FileText}>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="rx-patient-name">Patient name</Label>
              <Input id="rx-patient-name" value={rx.patient_name || ""} onChange={(e) => setField("patient_name", e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rx-diagnosis">Diagnosis</Label>
              <Input id="rx-diagnosis" value={rx.diagnosis || ""} onChange={(e) => setField("diagnosis", e.target.value)} placeholder="e.g. Viral fever" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="rx-doctor">Doctor</Label>
                <Input id="rx-doctor" value={rx.doctor_name || ""} onChange={(e) => setField("doctor_name", e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="rx-clinic">Clinic</Label>
                <Input id="rx-clinic" value={rx.clinic_name || ""} onChange={(e) => setField("clinic_name", e.target.value)} />
              </div>
            </div>
          </div>
        </Panel>
        <Panel title="Instructions & Follow-up" icon={FileText}>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="rx-instructions">Instructions for the patient</Label>
              <Textarea id="rx-instructions" rows={4} value={rx.instructions || ""} onChange={(e) => setField("instructions", e.target.value)}
                        placeholder="e.g. Take after meals, plenty of fluids, avoid cold food." />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rx-followup">Follow-up</Label>
              <Input id="rx-followup" value={rx.follow_up || ""} onChange={(e) => setField("follow_up", e.target.value)}
                     placeholder="e.g. Review in 5 days if symptoms persist" />
            </div>
          </div>
        </Panel>
      </div>

      <div className="mt-4 rounded-xl border border-border bg-card">
        <div className="px-5 py-4 border-b border-border flex items-center gap-2">
          <Pill className="w-4 h-4" />
          <span className="font-display font-bold text-sm">Medications</span>
          <Button
            variant="ghost" size="sm"
            className="ml-auto rounded-full"
            onClick={addMed}
            data-testid={SESSION_TIDS.addMedRowBtn}
          >
            <Plus className="w-3.5 h-3.5" /> Add med
          </Button>
        </div>
        <div className="p-5 space-y-3">
          {(rx.meds || []).map((m, i) => (
            <div key={i} className="grid grid-cols-1 md:grid-cols-[2fr_1fr_1fr_1fr_2fr_auto] gap-2 items-end">
              <FieldSm label={i === 0 ? "Name" : ""} value={m.name || ""} onChange={(v) => setMed(i, "name", v)} placeholder="Paracetamol" />
              <FieldSm label={i === 0 ? "Dose" : ""} value={m.dose || ""} onChange={(v) => setMed(i, "dose", v)} placeholder="500mg" />
              <FieldSm label={i === 0 ? "Frequency" : ""} value={m.frequency || ""} onChange={(v) => setMed(i, "frequency", v)} placeholder="TID" />
              <FieldSm label={i === 0 ? "Duration" : ""} value={m.duration || ""} onChange={(v) => setMed(i, "duration", v)} placeholder="3 days" />
              <FieldSm label={i === 0 ? "Note" : ""} value={m.note || ""} onChange={(v) => setMed(i, "note", v)} placeholder="After food" />
              <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => removeMed(i)} title="Remove">
                <Trash2 className="w-3.5 h-3.5 text-muted-foreground" />
              </Button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Panel({ title, icon: Icon, children }) {
  return (
    <div className="rounded-xl border border-border bg-card">
      <div className="px-5 py-4 border-b border-border flex items-center gap-2">
        <Icon className="w-4 h-4" />
        <span className="font-display font-bold text-sm">{title}</span>
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}
function FieldSm({ label, value, onChange, placeholder }) {
  return (
    <div className="grid gap-1">
      {label && <Label className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground">{label}</Label>}
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-9" />
    </div>
  );
}
