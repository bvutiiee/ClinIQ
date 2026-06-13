import React, { useState, useMemo, useCallback } from "react";
import { useParams, useLocation } from "wouter";
import { useGetConsultation, getGetConsultationQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import {
  Pill, Plus, Trash2, Save, Loader2, RefreshCw, Printer,
  CheckCircle2, Stethoscope, AlertTriangle, Edit2
} from "lucide-react";

interface MedicineEntry {
  id: string;
  name: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
}

interface PrescriptionDraft {
  patientName: string;
  date: string;
  diagnosis: string;
  medicines: MedicineEntry[];
  generalInstructions: string[];
  doctorNote: string;
}

export default function PrescriptionDraft() {
  const { id } = useParams<{ id: string }>();
  const consultationId = parseInt(id, 10);
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const [prescription, setPrescription] = useState<PrescriptionDraft | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [newInstruction, setNewInstruction] = useState("");

  const { data: consultation, isLoading } = useGetConsultation(consultationId, {
    query: { enabled: !!consultationId, queryKey: getGetConsultationQueryKey(consultationId) }
  });

  useMemo(() => {
    if (consultation?.prescriptionDraft && !prescription) {
      try {
        setPrescription(JSON.parse(consultation.prescriptionDraft));
      } catch { /* ignore */ }
    }
  }, [consultation?.prescriptionDraft]);

  const generatePrescription = useCallback(async () => {
    setIsGenerating(true);
    try {
      const base = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";
      const res = await fetch(`${base}/api/consultations/${consultationId}/generate-prescription`, { method: "POST" });
      if (!res.ok) throw new Error("Generation failed");
      const data = await res.json();
      if (data.parsedPrescription) {
        setPrescription(data.parsedPrescription);
        setIsDirty(false);
        toast({ title: "Prescription draft generated", description: "Review and edit before saving." });
      }
    } catch {
      toast({ title: "Failed to generate", description: "Could not generate prescription draft.", variant: "destructive" });
    } finally {
      setIsGenerating(false);
    }
  }, [consultationId, toast]);

  const savePrescription = useCallback(async () => {
    if (!prescription) return;
    setIsSaving(true);
    try {
      const base = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";
      const res = await fetch(`${base}/api/consultations/${consultationId}/prescription`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(prescription)
      });
      if (!res.ok) throw new Error("Save failed");
      setIsDirty(false);
      toast({ title: "Prescription saved", description: "Changes have been saved." });
    } catch {
      toast({ title: "Save failed", description: "Could not save prescription.", variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  }, [prescription, consultationId, toast]);

  const updateMedicine = (idx: number, field: keyof MedicineEntry, value: string) => {
    if (!prescription) return;
    const updated = [...prescription.medicines];
    updated[idx] = { ...updated[idx], [field]: value };
    setPrescription({ ...prescription, medicines: updated });
    setIsDirty(true);
  };

  const addMedicine = () => {
    if (!prescription) return;
    const newMed: MedicineEntry = {
      id: `m${Date.now()}`, name: "", dosage: "", frequency: "", duration: "", instructions: ""
    };
    setPrescription({ ...prescription, medicines: [...prescription.medicines, newMed] });
    setIsDirty(true);
  };

  const removeMedicine = (idx: number) => {
    if (!prescription) return;
    const updated = prescription.medicines.filter((_, i) => i !== idx);
    setPrescription({ ...prescription, medicines: updated });
    setIsDirty(true);
  };

  const addInstruction = () => {
    if (!prescription || !newInstruction.trim()) return;
    setPrescription({ ...prescription, generalInstructions: [...prescription.generalInstructions, newInstruction.trim()] });
    setNewInstruction("");
    setIsDirty(true);
  };

  const removeInstruction = (idx: number) => {
    if (!prescription) return;
    setPrescription({ ...prescription, generalInstructions: prescription.generalInstructions.filter((_, i) => i !== idx) });
    setIsDirty(true);
  };

  const printPrescription = () => {
    if (!prescription || !consultation) return;
    const win = window.open("", "_blank");
    if (!win) return;
    win.document.write(`<!DOCTYPE html><html><head><title>Prescription</title>
<style>
  body{font-family:Arial,sans-serif;font-size:13px;color:#111;padding:40px 50px;max-width:700px;margin:0 auto}
  h1{font-size:22px;color:#0284c7;margin-bottom:2px}
  .sub{color:#64748b;font-size:12px;margin-bottom:20px}
  .patient-row{display:flex;gap:40px;background:#f0f9ff;border:1px solid #bae6fd;border-radius:8px;padding:12px 16px;margin-bottom:20px}
  .field label{font-size:10px;font-weight:700;text-transform:uppercase;color:#0284c7;display:block}
  .section-title{font-size:11px;font-weight:700;text-transform:uppercase;color:#0284c7;border-bottom:1px solid #e0f2fe;padding-bottom:4px;margin:16px 0 10px}
  table{width:100%;border-collapse:collapse}
  th{background:#f0f9ff;font-size:10px;text-transform:uppercase;color:#0284c7;padding:6px 8px;text-align:left;border:1px solid #bae6fd}
  td{padding:8px;border:1px solid #e2e8f0;font-size:12px;vertical-align:top}
  ul{margin:0;padding-left:16px}li{margin-bottom:3px}
  .note{background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:10px 14px;font-size:12px;margin-top:16px}
  .footer{margin-top:30px;padding-top:12px;border-top:1px solid #e2e8f0;font-size:10px;color:#94a3b8;display:flex;justify-content:space-between}
  .print-btn{background:#0284c7;color:white;border:none;padding:8px 24px;border-radius:6px;cursor:pointer;font-size:13px;margin:0 0 20px 0}
  @media print{.print-btn{display:none}}
</style></head><body>
<button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
<h1>ClinIQ</h1><div class="sub">Medical Prescription — AI Assisted Draft</div>
<div class="patient-row">
  <div class="field"><label>Patient</label><strong>${prescription.patientName}</strong></div>
  <div class="field"><label>Date</label><strong>${prescription.date || format(new Date(), "yyyy-MM-dd")}</strong></div>
  <div class="field"><label>Diagnosis</label><strong>${prescription.diagnosis}</strong></div>
</div>
<div class="section-title">Medicines Prescribed</div>
<table><thead><tr><th>#</th><th>Medicine</th><th>Dosage</th><th>Frequency</th><th>Duration</th><th>Instructions</th></tr></thead><tbody>
${prescription.medicines.map((m, i) => `<tr><td>${i + 1}</td><td><strong>${m.name}</strong></td><td>${m.dosage}</td><td>${m.frequency}</td><td>${m.duration}</td><td>${m.instructions}</td></tr>`).join("")}
</tbody></table>
${prescription.generalInstructions.length > 0 ? `<div class="section-title">General Instructions</div><ul>${prescription.generalInstructions.map(i => `<li>${i}</li>`).join("")}</ul>` : ""}
${prescription.doctorNote ? `<div class="note"><strong>Doctor's Note:</strong> ${prescription.doctorNote}</div>` : ""}
<div class="footer"><span>ClinIQ — AI Clinical Assistant</span><span>This is a computer-generated draft for doctor review only</span></div>
</body></html>`);
    win.document.close();
  };

  if (isLoading) {
    return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-64 w-full" /></div>;
  }

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Pill className="h-6 w-6 text-primary" /> Prescription Draft
          </h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            {consultation?.patientName} · {consultation && format(new Date(consultation.createdAt), "MMM d, yyyy")}
            {isDirty && <span className="ml-2 text-amber-500 font-medium">● Unsaved changes</span>}
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button variant="outline" onClick={generatePrescription} disabled={isGenerating} size="sm">
            {isGenerating ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
            {prescription ? "Regenerate" : "Generate Draft"}
          </Button>
          {prescription && (
            <>
              <Button variant="outline" onClick={printPrescription} size="sm">
                <Printer className="h-4 w-4 mr-2" /> Print
              </Button>
              <Button onClick={savePrescription} disabled={isSaving || !isDirty} size="sm">
                {isSaving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                Save Changes
              </Button>
            </>
          )}
        </div>
      </div>

      {!prescription ? (
        <Card className="flex flex-col items-center justify-center min-h-[360px] border-dashed border-2">
          <CardContent className="flex flex-col items-center text-center p-8 gap-4">
            <div className="h-16 w-16 bg-primary/10 rounded-full flex items-center justify-center">
              <Pill className="h-8 w-8 text-primary" />
            </div>
            <h3 className="text-xl font-semibold">No Prescription Draft</h3>
            <p className="text-muted-foreground max-w-sm">
              Generate an AI-drafted prescription from the consultation transcript. You can edit all fields before saving or printing.
            </p>
            <Button onClick={generatePrescription} disabled={isGenerating} size="lg">
              {isGenerating ? <><Loader2 className="h-5 w-5 mr-2 animate-spin" />Generating...</> : <><Pill className="h-5 w-5 mr-2" />Generate Draft</>}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* AI Draft notice */}
          <div className="flex items-start gap-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 rounded-xl p-4">
            <AlertTriangle className="h-5 w-5 text-amber-600 mt-0.5 flex-shrink-0" />
            <div className="text-sm">
              <p className="font-semibold text-amber-800 dark:text-amber-200">AI-generated draft — requires doctor review</p>
              <p className="text-amber-700 dark:text-amber-300 mt-0.5">Review all details carefully. Edit any field before saving or printing. The doctor retains full clinical authority.</p>
            </div>
          </div>

          {/* Patient + Diagnosis */}
          <Card className="shadow-sm">
            <CardHeader className="pb-3 border-b bg-primary/5">
              <CardTitle className="text-base flex items-center gap-2">
                <Stethoscope className="h-4 w-4 text-primary" /> Consultation Details
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block mb-1">Patient</label>
                <Input value={prescription.patientName} onChange={e => { setPrescription({ ...prescription, patientName: e.target.value }); setIsDirty(true); }} />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block mb-1">Date</label>
                <Input value={prescription.date} onChange={e => { setPrescription({ ...prescription, date: e.target.value }); setIsDirty(true); }} />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block mb-1">Diagnosis</label>
                <Input value={prescription.diagnosis} onChange={e => { setPrescription({ ...prescription, diagnosis: e.target.value }); setIsDirty(true); }} />
              </div>
            </CardContent>
          </Card>

          {/* Medicines */}
          <Card className="shadow-sm">
            <CardHeader className="pb-3 border-b flex flex-row items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <Pill className="h-4 w-4 text-blue-500" /> Medicines
              </CardTitle>
              <Button variant="outline" size="sm" onClick={addMedicine}>
                <Plus className="h-3.5 w-3.5 mr-1.5" /> Add Medicine
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {prescription.medicines.length === 0 ? (
                <div className="p-6 text-center text-muted-foreground text-sm">No medicines added. Click "Add Medicine" to add one.</div>
              ) : (
                <div className="divide-y">
                  {prescription.medicines.map((med, idx) => (
                    <div key={med.id || idx} className="p-4 grid grid-cols-2 sm:grid-cols-6 gap-3 items-end">
                      <div className="col-span-2 sm:col-span-2">
                        <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1">Medicine Name</label>
                        <Input value={med.name} onChange={e => updateMedicine(idx, "name", e.target.value)} placeholder="e.g. Paracetamol" className="font-medium" />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1">Dosage</label>
                        <Input value={med.dosage} onChange={e => updateMedicine(idx, "dosage", e.target.value)} placeholder="500mg" />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1">Frequency</label>
                        <Input value={med.frequency} onChange={e => updateMedicine(idx, "frequency", e.target.value)} placeholder="Twice daily" />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1">Duration</label>
                        <Input value={med.duration} onChange={e => updateMedicine(idx, "duration", e.target.value)} placeholder="5 days" />
                      </div>
                      <div className="flex gap-2 items-end">
                        <div className="flex-1">
                          <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1">Instructions</label>
                          <Input value={med.instructions} onChange={e => updateMedicine(idx, "instructions", e.target.value)} placeholder="After meals" />
                        </div>
                        <Button variant="ghost" size="sm" onClick={() => removeMedicine(idx)} className="text-destructive hover:text-destructive h-9 w-9 p-0 flex-shrink-0">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* General Instructions */}
          <Card className="shadow-sm">
            <CardHeader className="pb-3 border-b">
              <CardTitle className="text-base flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-500" /> General Instructions
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5 space-y-3">
              <div className="flex gap-2">
                <Input
                  value={newInstruction}
                  onChange={e => setNewInstruction(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && addInstruction()}
                  placeholder="Add instruction (press Enter)"
                />
                <Button variant="outline" onClick={addInstruction} size="sm" className="flex-shrink-0">
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              {prescription.generalInstructions.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {prescription.generalInstructions.map((inst, i) => (
                    <Badge key={i} variant="secondary" className="pl-3 pr-1 py-1.5 text-sm flex items-center gap-1.5">
                      {inst}
                      <button onClick={() => removeInstruction(i)} className="hover:text-destructive rounded-full p-0.5">
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Doctor's Note */}
          <Card className="shadow-sm">
            <CardHeader className="pb-3 border-b">
              <CardTitle className="text-base flex items-center gap-2">
                <Edit2 className="h-4 w-4 text-muted-foreground" /> Doctor's Note
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5">
              <Textarea
                value={prescription.doctorNote}
                onChange={e => { setPrescription({ ...prescription, doctorNote: e.target.value }); setIsDirty(true); }}
                placeholder="Any additional notes for the patient..."
                rows={3}
              />
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
