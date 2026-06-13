import React, { useMemo, useCallback, useState, useEffect } from "react";
import { useParams, useLocation } from "wouter";
import { 
  useGetConsultation, 
  getGetConsultationQueryKey,
  useGenerateSummary,
  useGenerateCompliance,
  useUpdateCheckpoints
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  FileText, Activity, Pill, Thermometer, Calendar,
  Loader2, RefreshCw, FileCheck2, Download, FileDown, Printer,
  Brain, Microscope, FlaskConical, ArrowRight, Layers, Clock, AlertTriangle, Stethoscope,
  Sun, CloudSun, Sunset, Moon, Check, Copy, CheckCircle2, Heart, Users, User, Share2,
  Globe, MessageSquare, HelpCircle, CheckSquare, AlertCircle
} from "lucide-react";
import { MedicalSummary } from "@workspace/api-client-react";

interface ClinicalEntities {
  symptoms: {
    name: string;
    duration?: string;
    severity?: string;
    bodyPart?: string;
    originalTerm?: string;
    sourceSnippet?: string;
    confidence?: number;
  }[];
  vitals: { name: string; value: string; isAbnormal?: boolean; sourceSnippet?: string }[];
  medicationsDiscussed: (string | { name: string; sourceSnippet?: string })[];
  testsDiscussed: (string | { name: string; sourceSnippet?: string })[];
  allergies: string[];
  chiefComplaint: string;
  languagesMixed: string[];
  riskSignals?: { signal: string; severity: "low" | "medium" | "high"; action?: string }[];
  possibleConditionCategory?: string;
  confidenceScore?: number;
  extractionNotes?: string;
  ai_suggestion?: boolean;
}

function getMedName(m: string | { name: string; sourceSnippet?: string }): string {
  return typeof m === "string" ? m : m.name;
}
function getMedSnippet(m: string | { name: string; sourceSnippet?: string }): string | undefined {
  return typeof m === "string" ? undefined : m.sourceSnippet;
}

interface FollowUpPlan {
  recommendedInterval: string;
  followUpDate: string;
  reasonForFollowUp: string;
  watchForSymptoms: string[];
  testsBeforeNextVisit: string[];
  lifestyleInstructions: string[];
  urgency: string;
}

interface TranscriptEntry {
  speaker: string;
  text: string;
  timestamp: string;
}

export default function SummaryConsultation() {
  const { id } = useParams<{ id: string }>();
  const consultationId = parseInt(id, 10);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [isExtractingEntities, setIsExtractingEntities] = useState(false);
  const [isGeneratingFollowUp, setIsGeneratingFollowUp] = useState(false);
  const [localEntities, setLocalEntities] = useState<ClinicalEntities | null>(null);
  const [localFollowUpPlan, setLocalFollowUpPlan] = useState<FollowUpPlan | null>(null);
  const [translationMode, setTranslationMode] = useState<"raw" | "normalized" | "patient">("raw");
  const [recommendedQuestions, setRecommendedQuestions] = useState<Array<{ id: string; text: string; completed: boolean }>>([
    { id: "q1", text: "Any travel history in the past 14 days?", completed: false },
    { id: "q2", text: "Any occurrences of vomiting or diarrhea?", completed: false },
    { id: "q3", text: "Are there any known drug allergies to Penicillins or Sulfa drugs?", completed: false },
    { id: "q4", text: "Is there any history of diabetes, hypertension, or chronic kidney disease?", completed: false }
  ]);

  const handleToggleQuestion = (qid: string) => {
    setRecommendedQuestions(prev => prev.map(q => q.id === qid ? { ...q, completed: !q.completed } : q));
  };

  const [clinicSettings, setClinicSettings] = useState<{
    doctorName: string;
    doctorRegNo: string;
    doctorQualifications: string;
    clinicName: string;
    clinicAddress: string;
    clinicContact: string;
    clinicTimings: string;
  } | null>(null);

  const [activeTab, setActiveTab] = useState<"clinical" | "compliance">("clinical");
  const [complianceLang, setComplianceLang] = useState<"en" | "hi" | "od" | "bn">("en");
  const [complianceViewpoint, setComplianceViewpoint] = useState<"patient" | "caregiver">("patient");
  const { data: consultation, isLoading } = useGetConsultation(consultationId, {
    query: { enabled: !!consultationId, queryKey: getGetConsultationQueryKey(consultationId) }
  });

  const generateCompliance = useGenerateCompliance({
    mutation: {
      onSuccess: (data) => {
        toast({ title: "Compliance plan generated", description: "Patient compliance details compiled successfully." });
        queryClient.setQueryData(getGetConsultationQueryKey(consultationId), data);
      },
      onError: () => {
        toast({ title: "Generation failed", description: "Failed to compile compliance details. Please try again.", variant: "destructive" });
      }
    }
  });

  const updateCheckpoints = useUpdateCheckpoints({
    mutation: {
      onSuccess: (data) => {
        queryClient.setQueryData(getGetConsultationQueryKey(consultationId), data);
      },
      onError: () => {
        toast({ title: "Update failed", description: "Failed to update checkpoint status.", variant: "destructive" });
      }
    }
  });

  const parsedCompliancePlan = useMemo<any | null>(() => {
    if (!consultation?.compliancePlan) return null;
    try {
      return JSON.parse(consultation.compliancePlan);
    } catch {
      return null;
    }
  }, [consultation?.compliancePlan]);

  const parsedRecoveryCheckpoints = useMemo<any[]>(() => {
    if (!consultation?.recoveryCheckpoints) return [];
    try {
      return JSON.parse(consultation.recoveryCheckpoints);
    } catch {
      return [];
    }
  }, [consultation?.recoveryCheckpoints]);

  useEffect(() => {
    const base = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";
    fetch(`${base}/api/clinic-settings`)
      .then(r => r.json())
      .then(data => setClinicSettings(data))
      .catch(() => {});
  }, []);

  const generateSummary = useGenerateSummary({
    mutation: {
      onSuccess: (data) => {
        toast({ title: "Summary generated", description: "The medical summary has been successfully created." });
        queryClient.setQueryData(getGetConsultationQueryKey(consultationId), data);
      },
      onError: () => {
        toast({ title: "Generation failed", description: "Failed to generate summary. Please try again.", variant: "destructive" });
      }
    }
  });

  const handleGenerateSummary = () => {
    generateSummary.mutate({ id: consultationId });
  };

  const parsedSummary = useMemo<MedicalSummary | null>(() => {
    if (!consultation?.summary) return null;
    try { return JSON.parse(consultation.summary) as MedicalSummary; }
    catch { return null; }
  }, [consultation?.summary]);

  const parsedTranscript = useMemo<TranscriptEntry[]>(() => {
    if (!consultation?.transcript) return [];
    try { return JSON.parse(consultation.transcript) as TranscriptEntry[]; }
    catch { return []; }
  }, [consultation?.transcript]);

  const parsedEntities = useMemo<ClinicalEntities | null>(() => {
    if (localEntities) return localEntities;
    if (!consultation?.clinicalEntities) return null;
    try { return JSON.parse(consultation.clinicalEntities) as ClinicalEntities; }
    catch { return null; }
  }, [consultation?.clinicalEntities, localEntities]);

  const missingVitals = useMemo(() => {
    const defaultVitals = ["Blood Pressure", "Heart Rate", "Body Temperature", "Weight"];
    const foundVitals = parsedEntities?.vitals?.map(v => v.name.toLowerCase()) ?? [];
    return defaultVitals.filter(dv => !foundVitals.some(fv => fv.includes(dv.toLowerCase())));
  }, [parsedEntities?.vitals]);

  const parsedFollowUpPlan = useMemo<FollowUpPlan | null>(() => {
    if (localFollowUpPlan) return localFollowUpPlan;
    if (!consultation?.followUpPlan) return null;
    try { return JSON.parse(consultation.followUpPlan) as FollowUpPlan; }
    catch { return null; }
  }, [consultation?.followUpPlan, localFollowUpPlan]);

  const handleExtractEntities = useCallback(async () => {
    setIsExtractingEntities(true);
    try {
      const base = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";
      const res = await fetch(`${base}/api/consultations/${consultationId}/extract-clinical-entities`, { method: "POST" });
      if (!res.ok) throw new Error("Extraction failed");
      const data = await res.json();
      if (data.parsedEntities) {
        setLocalEntities(data.parsedEntities);
        toast({ title: "Clinical entities extracted", description: "Structured medical data extracted from transcript." });
      }
    } catch {
      toast({ title: "Extraction failed", description: "Could not extract clinical entities.", variant: "destructive" });
    } finally { setIsExtractingEntities(false); }
  }, [consultationId, toast]);

  const handleGenerateFollowUp = useCallback(async () => {
    setIsGeneratingFollowUp(true);
    try {
      const base = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";
      const res = await fetch(`${base}/api/consultations/${consultationId}/generate-followup-plan`, { method: "POST" });
      if (!res.ok) throw new Error("Generation failed");
      const data = await res.json();
      if (data.parsedFollowUpPlan) {
        setLocalFollowUpPlan(data.parsedFollowUpPlan);
        toast({ title: "Follow-up plan generated", description: "Review the suggested follow-up schedule." });
      }
    } catch {
      toast({ title: "Failed", description: "Could not generate follow-up plan.", variant: "destructive" });
    } finally { setIsGeneratingFollowUp(false); }
  }, [consultationId, toast]);

  // Download transcript as a plain .txt file
  const handleDownloadTranscript = useCallback(() => {
    if (!consultation || parsedTranscript.length === 0) return;
    const lines = [
      `CONSULTATION TRANSCRIPT`,
      `=======================`,
      `Patient: ${consultation.patientName}${consultation.patientId ? ` (ID: ${consultation.patientId})` : ""}`,
      `Date: ${format(new Date(consultation.createdAt), "MMMM d, yyyy")}`,
      ``,
      ...parsedTranscript.map((e) => {
        const time = new Date(e.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        return `[${time}] ${e.speaker}: ${e.text}`;
      })
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ClinIQ_Transcript_${consultation.patientName.replace(/\s+/g, "_")}_${format(new Date(consultation.createdAt), "yyyy-MM-dd")}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    toast({ title: "Transcript downloaded", description: "The transcript has been saved as a .txt file." });
  }, [consultation, parsedTranscript, toast]);

  // Generate and print/download a PDF-ready HTML report
  const handleDownloadReport = useCallback(() => {
    if (!consultation || !parsedSummary) return;

    const dateStr = format(new Date(consultation.createdAt), "MMMM d, yyyy");
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      toast({ title: "Popup blocked", description: "Please allow popups for this site to download the report.", variant: "destructive" });
      return;
    }

    // Load Clinic branding from state or fallback
    const doctorName = clinicSettings?.doctorName ?? "Dr. Sharma";
    const doctorQualifications = clinicSettings?.doctorQualifications ?? "MBBS, MD (General Medicine)";
    const doctorRegNo = clinicSettings?.doctorRegNo ?? "MCI-12345";
    const clinicName = clinicSettings?.clinicName ?? "ClinIQ Family Clinic";
    const clinicAddress = clinicSettings?.clinicAddress ?? "123 Healthcare Lane, Bhubaneswar, Odisha";
    const clinicContact = clinicSettings?.clinicContact ?? "+91 98765 43210";
    const clinicTimings = clinicSettings?.clinicTimings ?? "Mon - Sat: 9:00 AM - 1:00 PM, 5:00 PM - 9:00 PM";

    const transcriptHtml = parsedTranscript.length > 0
      ? parsedTranscript.map(e => {
          const time = new Date(e.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          const cls = e.speaker === "Doctor" ? "doctor" : e.speaker === "Patient" ? "patient" : "unknown";
          return `<div class="entry ${cls}"><span class="speaker">${e.speaker}</span><span class="time">${time}</span><p>${e.text}</p></div>`;
        }).join("")
      : "<p class='none'>No transcript recorded.</p>";

    const symptomsHtml = parsedSummary.symptoms.length > 0
      ? `<ul class="item-list">${parsedSummary.symptoms.map((s: string) => `<li>${s}</li>`).join("")}</ul>`
      : "<p class='none'>None recorded.</p>";

    const testsHtml = parsedSummary.testsRecommended.length > 0
      ? `<ul class="item-list">${parsedSummary.testsRecommended.map((t: string) => `<li>${t}</li>`).join("")}</ul>`
      : "<p class='none'>None recommended.</p>";

    const vitalsHtml = parsedEntities && parsedEntities.vitals && parsedEntities.vitals.length > 0
      ? `<div class="vitals-grid">
          ${parsedEntities.vitals.map(v => `
            <div class="vital-row ${v.isAbnormal ? 'abnormal' : 'normal'}">
              <span>${v.name}</span>
              <span><strong>${v.value}</strong></span>
            </div>
          `).join("")}
         </div>`
      : "<p class='none'>No vitals recorded.</p>";

    const followUpHtml = parsedSummary.followUpDate
      ? `<div class="followup-box"><span>Follow-up Date:</span> <strong>${parsedSummary.followUpDate}</strong></div>`
      : "";

    // Parse structured medicines from draft or fallback
    let medicinesTableHtml = "";
    let parsedRx = null;
    if (consultation.prescriptionDraft) {
      try {
        parsedRx = JSON.parse(consultation.prescriptionDraft);
      } catch (e) { /* ignore */ }
    }

    if (parsedRx && parsedRx.medicines && parsedRx.medicines.length > 0) {
      medicinesTableHtml = `
        <table class="med-table">
          <thead>
            <tr>
              <th align="left">Medicine Name</th>
              <th align="left">Dosage</th>
              <th align="left">Frequency</th>
              <th align="left">Timing</th>
              <th align="left">Duration</th>
            </tr>
          </thead>
          <tbody>
            ${parsedRx.medicines.map((m: any) => `
              <tr>
                <td><strong>${m.name}</strong></td>
                <td>${m.dosage || "—"}</td>
                <td><span class="freq-badge">${m.frequency || "—"}</span></td>
                <td>${m.instructions || "—"}</td>
                <td>${m.duration || "—"}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
    } else if (parsedSummary.medicines && parsedSummary.medicines.length > 0) {
      medicinesTableHtml = `
        <ul class="fallback-meds">
          ${parsedSummary.medicines.map((m: string) => `<li><strong>${m}</strong></li>`).join("")}
        </ul>
      `;
    } else {
      medicinesTableHtml = "<p class='none'>No medications prescribed.</p>";
    }

    printWindow.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Prescription – ${consultation.patientName}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 13px; color: #1e293b; background: #fff; padding: 0; line-height: 1.5; }
    .page { max-width: 800px; margin: 0 auto; padding: 40px 48px; }

    /* Hospital Letterhead */
    .letterhead { display: flex; justify-content: space-between; align-items: stretch; border-bottom: 3px solid #0f766e; padding-bottom: 18px; margin-bottom: 24px; }
    .clinic-info { display: flex; gap: 12px; align-items: center; }
    .clinic-logo { width: 40px; height: 40px; border-radius: 8px; background: #0f766e; display: flex; align-items: center; justify-content: center; color: #fff; font-size: 22px; font-weight: bold; }
    .clinic-details h2 { font-size: 18px; font-weight: 800; color: #0f766e; letter-spacing: -0.5px; margin-bottom: 2px; }
    .clinic-details p { font-size: 10.5px; color: #64748b; font-weight: 500; }
    
    .doctor-info { text-align: right; display: flex; flex-direction: column; justify-content: center; }
    .doctor-info h3 { font-size: 15px; font-weight: 700; color: #1e293b; margin-bottom: 2px; }
    .doctor-info .qual { font-size: 10.5px; color: #0f766e; font-weight: 600; margin-bottom: 3px; }
    .doctor-info .reg { font-size: 9px; color: #64748b; font-weight: 500; background: #f1f5f9; padding: 1px 5px; border-radius: 9999px; display: inline-block; border: 1px solid #e2e8f0; width: fit-content; margin-left: auto; }

    /* Patient Details Box */
    .patient-box { background: #fafaf9; border: 1px solid #e7e5e4; border-radius: 8px; padding: 12px 16px; margin-bottom: 24px; display: flex; justify-content: space-between; gap: 16px; }
    .patient-field label { font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #0f766e; display: block; margin-bottom: 2px; }
    .patient-field span { font-size: 12px; font-weight: 600; color: #1c1917; }

    /* Layout structure: Two column grid */
    .prescription-grid { display: grid; grid-template-columns: 240px 1fr; gap: 28px; min-height: 480px; }
    .left-column { border-right: 1.5px solid #f1f5f9; padding-right: 20px; display: flex; flex-direction: column; gap: 20px; }
    .right-column { padding-left: 8px; display: flex; flex-direction: column; gap: 20px; }

    /* Section Cards */
    .section-title { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: #0f766e; border-bottom: 1.5px solid #ccfbf1; padding-bottom: 4px; margin-bottom: 10px; }
    .left-column .item-list { list-style: none; padding-left: 0; }
    .left-column .item-list li { font-size: 11.5px; margin-bottom: 6px; font-weight: 500; display: flex; align-items: center; gap: 6px; }
    .left-column .item-list li::before { content: "•"; color: #0f766e; font-weight: bold; }

    /* Vitals Table */
    .vitals-grid { display: flex; flex-direction: column; gap: 5px; }
    .vital-row { display: flex; justify-content: space-between; align-items: center; padding: 5px 8px; border-radius: 5px; border: 1px solid #e7e5e4; font-size: 11px; }
    .vital-row.abnormal { background: #fef2f2; border-color: #fca5a5; color: #991b1b; font-weight: 600; }
    .vital-row.normal { background: #f0fdf4; border-color: #bbf7d0; color: #166534; }

    /* Right Column: Rx and Medications */
    .rx-title-box { display: flex; align-items: center; gap: 8px; margin-bottom: -10px; }
    .rx-symbol { font-family: 'Times New Roman', Times, serif; font-size: 36px; font-weight: bold; color: #0f766e; line-height: 1; margin-top: -6px; }
    
    .med-table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    .med-table th { background: #f8fafc; border-bottom: 2px solid #e2e8f0; padding: 8px; font-size: 9.5px; font-weight: 700; text-transform: uppercase; color: #64748b; }
    .med-table td { padding: 9px 8px; border-bottom: 1px solid #f1f5f9; font-size: 12px; vertical-align: middle; }
    .med-table tr:hover { background: #f8fafc; }
    .freq-badge { background: #ccfbf1; color: #0f766e; font-weight: 700; font-size: 9.5px; padding: 2px 5px; border-radius: 4px; text-transform: uppercase; }

    .fallback-meds { list-style: decimal; padding-left: 20px; }
    .fallback-meds li { margin-bottom: 8px; font-size: 12.5px; }

    /* Sign Block */
    .sign-block { margin-top: auto; padding-top: 36px; display: flex; flex-direction: column; align-items: flex-end; }
    .sign-line { width: 160px; border-top: 1.5px solid #1e293b; margin-bottom: 4px; }
    .sign-text { font-size: 10.5px; font-weight: 600; color: #64748b; text-align: center; width: 160px; }

    .none { color: #94a3b8; font-style: italic; font-size: 11px; }

    /* Transcript */
    .transcript-area { border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; background: #f8fafc; max-height: 200px; overflow: hidden; margin-top: 24px; }
    .entry { margin-bottom: 10px; }
    .entry .speaker { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; }
    .entry .time { font-size: 9.5px; color: #94a3b8; margin-left: 6px; }
    .entry p { margin-top: 2px; font-size: 12px; line-height: 1.4; padding: 6px 8px; border-radius: 6px; }
    .entry.doctor .speaker { color: #0f766e; }
    .entry.doctor p { background: #e6f4f2; border-left: 3px solid #0f766e; }
    .entry.patient .speaker { color: #ea580c; }
    .entry.patient p { background: #fff7ed; border-left: 3px solid #ea580c; }
    .entry.unknown p { background: #f1f5f9; }

    /* Footer */
    .report-footer { margin-top: 32px; padding-top: 12px; border-top: 1px solid #e2e8f0; font-size: 9px; color: #94a3b8; display: flex; justify-content: space-between; }

    /* Print actions */
    .print-actions { text-align: center; padding: 20px; background: #f8fafc; border-bottom: 1px solid #e2e8f0; }
    .print-btn { background: #0f766e; color: white; border: none; padding: 8px 24px; border-radius: 6px; font-size: 13.5px; font-weight: 600; cursor: pointer; margin-right: 10px; }
    .print-btn:hover { background: #115e59; }
    .close-btn { background: #fff; color: #475569; border: 1px solid #cbd5e1; padding: 8px 18px; border-radius: 6px; font-size: 13.5px; cursor: pointer; }
    @media print { .print-actions { display: none !important; } }
  </style>
</head>
<body>
<div class="print-actions">
  <button class="print-btn" onclick="window.print()">&#128438; Print / Save as PDF</button>
  <button class="close-btn" onclick="window.close()">Close</button>
</div>
<div class="page">
  <div class="letterhead">
    <div class="clinic-info">
      <div class="clinic-logo">Rx</div>
      <div class="clinic-details">
        <h2>${clinicName}</h2>
        <p>${clinicAddress}</p>
        <p>Ph: ${clinicContact} | Hours: ${clinicTimings}</p>
      </div>
    </div>
    <div class="doctor-info">
      <h3>${doctorName}</h3>
      <span class="qual">${doctorQualifications}</span>
      <span class="reg">Registration No: ${doctorRegNo}</span>
    </div>
  </div>

  <div class="patient-box">
    <div class="patient-field"><label>Patient Name</label><span>${consultation.patientName}</span></div>
    ${consultation.patientId ? `<div class="patient-field"><label>Patient ID</label><span>${consultation.patientId}</span></div>` : ""}
    <div class="patient-field"><label>Consult Date</label><span>${dateStr}</span></div>
    <div class="patient-field"><label>Report ID</label><span>CLIN-${consultation.id.toString().padStart(4, "0")}</span></div>
  </div>

  <div class="prescription-grid">
    <!-- Left Column: Symptoms, Findings, Tests -->
    <div class="left-column">
      <div>
        <div class="section-title">Chief Complaints</div>
        ${symptomsHtml}
      </div>

      <div>
        <div class="section-title">Vitals Recorded</div>
        ${vitalsHtml}
      </div>

      <div>
        <div class="section-title">Recommended Tests</div>
        ${testsHtml}
      </div>
    </div>

    <!-- Right Column: Rx, Medications, Instructions -->
    <div class="right-column">
      <div class="rx-title-box">
        <span class="rx-symbol">R<sub>x</sub></span>
        <div class="section-title" style="flex: 1; border-bottom: none; margin-bottom: 0; padding-bottom: 0;">Prescription / Rx</div>
      </div>
      
      <div style="border-top: 1.5px solid #ccfbf1; padding-top: 10px;">
        ${medicinesTableHtml}
      </div>

      ${parsedSummary.notes ? `
      <div style="margin-top: 12px;">
        <div class="section-title">Advice / Clinical Notes</div>
        <p style="font-size: 12.5px; white-space: pre-wrap; color: #334155; line-height: 1.6;">${parsedSummary.notes}</p>
      </div>` : ""}

      ${followUpHtml ? `
      <div style="margin-top: 10px;">
        <div class="section-title">Follow-up Schedule</div>
        ${followUpHtml}
      </div>` : ""}

      <div class="sign-block">
        <div class="sign-line"></div>
        <div class="sign-text">${doctorName}</div>
        <div class="sign-text" style="font-size: 8px; font-weight: normal;">Authorized Signature / Stamp</div>
      </div>
    </div>
  </div>

  ${parsedTranscript.length > 0 ? `
  <div class="transcript-area">
    <div class="section-title" style="font-size: 9px; margin-bottom: 8px; border-bottom-color: #e2e8f0;">Discussion Summary (Recorded)</div>
    ${transcriptHtml}
  </div>` : ""}

  <div class="report-footer">
    <span>ClinIQ &mdash; AI Multilingual Clinical Scribe Infrastructure</span>
    <span>Confidential &mdash; Generated for Doctor Review Only</span>
  </div>
</div>
</body>
</html>`);

    printWindow.document.close();
  }, [consultation, parsedSummary, parsedTranscript, clinicSettings, parsedEntities, toast]);

  const handlePrintDischargeCard = useCallback((lang: "en" | "hi" | "od" | "bn") => {
    if (!consultation || !parsedCompliancePlan) return;

    const dateStr = format(new Date(consultation.createdAt), "MMMM d, yyyy");
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      toast({ title: "Popup blocked", description: "Please allow popups for this site to print the discharge card.", variant: "destructive" });
      return;
    }

    const doctorName = clinicSettings?.doctorName ?? "Dr. Sharma";
    const doctorQualifications = clinicSettings?.doctorQualifications ?? "MBBS, MD (General Medicine)";
    const doctorRegNo = clinicSettings?.doctorRegNo ?? "MCI-12345";
    const clinicName = clinicSettings?.clinicName ?? "ClinIQ Family Clinic";
    const clinicAddress = clinicSettings?.clinicAddress ?? "123 Healthcare Lane, Bhubaneswar, Odisha";
    const clinicContact = clinicSettings?.clinicContact ?? "+91 98765 43210";
    const clinicTimings = clinicSettings?.clinicTimings ?? "Mon - Sat: 9:00 AM - 1:00 PM, 5:00 PM - 9:00 PM";

    const langNames = {
      en: "English",
      hi: "Hindi (हिन्दी)",
      od: "Odia (ଓଡ଼ିଆ)",
      bn: "Bengali (বাংলা)"
    };

    // 1. Build Medications Table
    const meds = parsedCompliancePlan.medications || [];
    const medsTableHtml = meds.length > 0
      ? `<table class="med-table">
          <thead>
            <tr>
              <th align="left">Medicine Name</th>
              <th align="left">Purpose</th>
              <th align="center">M</th>
              <th align="center">A</th>
              <th align="center">E</th>
              <th align="center">N</th>
              <th align="left">Food & Safety Rules</th>
            </tr>
          </thead>
          <tbody>
            ${meds.map((m: any) => `
              <tr>
                <td><strong>${m.name}</strong><br/><span class="dosage-sub">${m.dosage || ""} - ${m.timing || ""}</span></td>
                <td><span class="purpose-text">${m.purpose || "—"}</span></td>
                <td align="center">${m.grid?.morning ? '<span class="tick">✔</span>' : '<span class="dash">—</span>'}</td>
                <td align="center">${m.grid?.afternoon ? '<span class="tick">✔</span>' : '<span class="dash">—</span>'}</td>
                <td align="center">${m.grid?.evening ? '<span class="tick">✔</span>' : '<span class="dash">—</span>'}</td>
                <td align="center">${m.grid?.night ? '<span class="tick">✔</span>' : '<span class="dash">—</span>'}</td>
                <td>
                  <span class="food-relation">${m.foodRelation || ""}</span><br/>
                  <span class="food-rules-text">${m.foodRules || ""}</span>
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>`
      : "<p class='none'>No medications generated in the compliance plan.</p>";

    // 2. Build Timeline Events
    const timeline = parsedCompliancePlan.visualTimeline || [];
    const timelineHtml = timeline.length > 0
      ? `<div class="timeline-container">
          ${timeline.map((t: any) => {
            const timeIcon = t.timeOfDay === "Morning" ? "☀️" : t.timeOfDay === "Afternoon" ? "🌤️" : t.timeOfDay === "Evening" ? "🌅" : "🌙";
            return `
              <div class="timeline-item">
                <div class="timeline-badge">${timeIcon}</div>
                <div class="timeline-content">
                  <span class="timeline-time">${t.time} - ${t.timeOfDay}</span>
                  <h4 class="timeline-title">${t.title}</h4>
                  <p class="timeline-subtitle">${t.subtitle}</p>
                </div>
              </div>
            `;
          }).join("")}
         </div>`
      : "<p class='none'>No timeline events defined.</p>";

    // 3. Build Multilingual Patient & Caregiver Instructions
    const instructions = parsedCompliancePlan.multilingualInstructions?.[lang] || { patient: "", caregiver: "" };
    const instructionsHtml = `
      <div class="instructions-section">
        <div class="instruction-box patient">
          <h3>Patient Action Guide</h3>
          <p>${instructions.patient || "No specific instructions compiled."}</p>
        </div>
        <div class="instruction-box caregiver">
          <h3>Caregiver Support Guide</h3>
          <p>${instructions.caregiver || "No specific instructions compiled."}</p>
        </div>
      </div>
    `;

    // 4. Build Safety Alerts
    const safety = parsedCompliancePlan.safetyWarnings || [];
    const safetyHtml = safety.length > 0
      ? `<div class="safety-grid">
          ${safety.map((s: any) => `
            <div class="safety-card ${s.severity ? s.severity.toLowerCase() : "info"}">
              <strong>${s.title}</strong>
              <p>${s.description}</p>
            </div>
          `).join("")}
         </div>`
      : "<p class='none'>No specific safety alerts generated.</p>";

    // 5. Build Follow Up Plan
    const followUps = parsedCompliancePlan.followUps || [];
    const followUpsHtml = followUps.length > 0
      ? `<ul class="followup-list">
          ${followUps.map((f: any) => `
            <li>
              <div class="followup-task">${f.task}</div>
              <div class="followup-meta">Due within <strong>${f.dueDays} days</strong> · Urgency: <span class="urgency-badge ${f.urgency.toLowerCase()}">${f.urgency}</span></div>
            </li>
          `).join("")}
         </ul>`
      : (consultation.summary ? (() => {
          try {
            const summary = JSON.parse(consultation.summary);
            if (summary.followUpDate) {
              return `<p>Follow-up scheduled for: <strong>${summary.followUpDate}</strong></p>`;
            }
          } catch {}
          return "<p class='none'>No follow-up actions set.</p>";
        })() : "<p class='none'>No follow-up actions set.</p>");

    printWindow.document.write(`<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8" />
  <title>Patient Discharge Card & Compliance Plan – ${consultation.patientName}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 11px; color: #1e293b; background: #fff; line-height: 1.35; padding: 0; }
    
    .page { max-width: 800px; margin: 0 auto; padding: 25px 35px; }
    
    /* Hospital Letterhead */
    .letterhead { display: flex; justify-content: space-between; align-items: stretch; border-bottom: 2.5px solid #0891b2; padding-bottom: 10px; margin-bottom: 14px; }
    .clinic-info { display: flex; gap: 10px; align-items: center; }
    .clinic-logo { width: 32px; height: 32px; border-radius: 6px; background: #0891b2; display: flex; align-items: center; justify-content: center; color: #fff; font-size: 16px; font-weight: bold; }
    .clinic-details h2 { font-size: 14px; font-weight: 800; color: #0891b2; margin-bottom: 1px; }
    .clinic-details p { font-size: 9.5px; color: #64748b; }
    
    .doctor-info { text-align: right; }
    .doctor-info h3 { font-size: 12.5px; font-weight: 700; color: #1e293b; }
    .doctor-info .qual { font-size: 9.5px; color: #0891b2; font-weight: 600; }
    .doctor-info .reg { font-size: 7.5px; color: #64748b; background: #f1f5f9; padding: 1px 4px; border-radius: 999px; border: 1px solid #e2e8f0; }

    /* Title Block */
    .doc-title-card { background: #ecfeff; border: 1px solid #c5f2f7; border-radius: 6px; padding: 6px 10px; margin-bottom: 12px; text-align: center; }
    .doc-title-card h1 { font-size: 13px; color: #0891b2; font-weight: 800; margin-bottom: 2px; text-transform: uppercase; letter-spacing: 0.5px; }
    .doc-title-card p { font-size: 9.5px; color: #0e7490; font-weight: 500; }

    /* Patient Info Box */
    .patient-box { background: #fafaf9; border: 1px solid #e7e5e4; border-radius: 6px; padding: 8px 12px; margin-bottom: 14px; display: flex; justify-content: space-between; gap: 10px; }
    .patient-field label { font-size: 7.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #0891b2; display: block; }
    .patient-field span { font-size: 10.5px; font-weight: 600; color: #1c1917; }
    .compliance-score-badge { background: #f0fdf4; border: 1px solid #bbf7d0; color: #166534; padding: 2px 6px; border-radius: 4px; font-size: 9.5px; font-weight: 700; }

    /* Section Styles */
    .section-title { font-size: 9px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #0891b2; border-bottom: 1.5px solid #e2e8f0; padding-bottom: 3px; margin-bottom: 6px; }

    /* Layout structure: Two column grid */
    .layout-grid { display: grid; grid-template-columns: 1fr 240px; gap: 18px; }
    .left-col { display: flex; flex-direction: column; gap: 14px; }
    .right-col { border-left: 1px solid #f1f5f9; padding-left: 14px; display: flex; flex-direction: column; gap: 14px; }

    /* Medications Table */
    .med-table { width: 100%; border-collapse: collapse; margin-top: 4px; }
    .med-table th { background: #f8fafc; border-bottom: 2px solid #cbd5e1; padding: 5px; font-size: 8.5px; font-weight: 700; text-transform: uppercase; color: #64748b; }
    .med-table td { padding: 5px; border-bottom: 1px solid #f1f5f9; font-size: 10.5px; vertical-align: middle; }
    .dosage-sub { font-size: 9px; color: #64748b; }
    .purpose-text { font-size: 9.5px; color: #475569; }
    .tick { color: #166534; font-weight: bold; font-size: 11px; }
    .dash { color: #cbd5e1; }
    .food-relation { font-weight: 700; font-size: 9px; color: #0e7490; }
    .food-rules-text { font-size: 8.5px; color: #64748b; line-height: 1.1; display: block; }

    /* Timeline events */
    .timeline-container { display: flex; flex-direction: column; gap: 6px; margin-top: 4px; }
    .timeline-item { display: flex; gap: 6px; position: relative; }
    .timeline-item::after { content: ""; position: absolute; left: 9px; top: 20px; bottom: -10px; width: 1.5px; background: #e2e8f0; z-index: 1; }
    .timeline-item:last-child::after { display: none; }
    .timeline-badge { width: 20px; height: 20px; border-radius: 50%; background: #ecfeff; border: 1.5px solid #0891b2; display: flex; align-items: center; justify-content: center; font-size: 10px; z-index: 2; }
    .timeline-content { flex: 1; padding-bottom: 4px; }
    .timeline-time { font-size: 8px; font-weight: 700; color: #0891b2; text-transform: uppercase; }
    .timeline-title { font-size: 10.5px; font-weight: 700; margin: 1px 0; }
    .timeline-subtitle { font-size: 9px; color: #475569; }

    /* Multilingual Instructions */
    .instructions-section { display: flex; flex-direction: column; gap: 6px; }
    .instruction-box { padding: 6px 8px; border-radius: 6px; border: 1px solid #e2e8f0; }
    .instruction-box h3 { font-size: 10px; font-weight: 700; margin-bottom: 3px; }
    .instruction-box p { font-size: 10px; color: #334155; line-height: 1.35; }
    .instruction-box.patient { background: #f0fdfa; border-color: #ccfbf1; border-left: 3px solid #0d9488; }
    .instruction-box.patient h3 { color: #0d9488; }
    .instruction-box.caregiver { background: #fdf2f8; border-color: #fce7f3; border-left: 3px solid #db2777; }
    .instruction-box.caregiver h3 { color: #db2777; }

    /* Safety Cards */
    .safety-grid { display: flex; flex-direction: column; gap: 5px; }
    .safety-card { padding: 5px 6px; border-radius: 6px; border: 1px dotted #e2e8f0; font-size: 9.5px; }
    .safety-card strong { display: block; margin-bottom: 1px; }
    .safety-card p { color: #475569; line-height: 1.25; }
    .safety-card.warning { background: #fffbeb; border-color: #fef3c7; border-left: 3px solid #d97706; }
    .safety-card.warning strong { color: #b45309; }
    .safety-card.caution { background: #fff7ed; border-color: #ffedd5; border-left: 3px solid #ea580c; }
    .safety-card.caution strong { color: #c2410c; }
    .safety-card.info { background: #eff6ff; border-color: #dbeafe; border-left: 3px solid #2563eb; }
    .safety-card.info strong { color: #1d4ed8; }

    /* Follow Up List */
    .followup-list { list-style: none; display: flex; flex-direction: column; gap: 5px; }
    .followup-list li { background: #fafaf9; border: 1px solid #e7e5e4; border-radius: 6px; padding: 5px 6px; }
    .followup-task { font-size: 10px; font-weight: 600; color: #1c1917; }
    .followup-meta { font-size: 8.5px; color: #64748b; margin-top: 1px; }
    .urgency-badge { font-weight: 700; font-size: 7.5px; padding: 1px 3px; border-radius: 3px; text-transform: uppercase; }
    .urgency-badge.high { background: #fef2f2; color: #991b1b; }
    .urgency-badge.medium { background: #fffbeb; color: #92400e; }
    .urgency-badge.low { background: #f0fdf4; color: #166534; }

    .sign-block { margin-top: auto; padding-top: 15px; display: flex; flex-direction: column; align-items: flex-end; }
    .sign-line { width: 110px; border-top: 1px dashed #475569; margin-bottom: 2px; }
    .sign-text { font-size: 8px; font-weight: 600; color: #475569; width: 110px; text-align: center; }

    .none { color: #94a3b8; font-style: italic; font-size: 9px; }

    /* Print actions */
    .print-actions { text-align: center; padding: 10px; background: #f8fafc; border-bottom: 1px solid #e2e8f0; }
    .print-btn { background: #0891b2; color: white; border: none; padding: 5px 16px; border-radius: 4px; font-size: 11px; font-weight: 600; cursor: pointer; margin-right: 6px; }
    .print-btn:hover { background: #0e7490; }
    .close-btn { background: #fff; color: #475569; border: 1px solid #cbd5e1; padding: 5px 12px; border-radius: 4px; font-size: 11px; cursor: pointer; }
    @media print { 
      .print-actions { display: none !important; }
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
<div class="print-actions">
  <button class="print-btn" onclick="window.print()">&#128438; Print Discharge Card</button>
  <button class="close-btn" onclick="window.close()">Close</button>
</div>
<div class="page">
  <div class="letterhead">
    <div class="clinic-info">
      <div class="clinic-logo">Rx</div>
      <div class="clinic-details">
        <h2>${clinicName}</h2>
        <p>${clinicAddress}</p>
        <p>Ph: ${clinicContact} | Timings: ${clinicTimings}</p>
      </div>
    </div>
    <div class="doctor-info">
      <h3>${doctorName}</h3>
      <span class="qual">${doctorQualifications}</span><br/>
      <span class="reg">Reg No: ${doctorRegNo}</span>
    </div>
  </div>

  <div class="doc-title-card">
    <h1>Patient Discharge Card & Compliance Plan</h1>
    <p>Simultaneous printout generated in ${langNames[lang]} for family outcomes assistance</p>
  </div>

  <div class="patient-box">
    <div class="patient-field"><label>Patient Name</label><span>${consultation.patientName}</span></div>
    ${consultation.patientId ? `<div class="patient-field"><label>Patient ID</label><span>${consultation.patientId}</span></div>` : ""}
    <div class="patient-field"><label>Discharge Date</label><span>${dateStr}</span></div>
    <div class="patient-field">
      <label>Outcome Score</label>
      <span class="compliance-score-badge">
        Score: ${consultation.complianceScore !== null ? consultation.complianceScore : 100}%
      </span>
    </div>
  </div>

  <div class="layout-grid">
    <!-- Left Column: Medications Table and Multilingual Instructions -->
    <div class="left-col">
      <div>
        <div class="section-title">Medication Timetable & Food Rules</div>
        ${medsTableHtml}
      </div>

      <div>
        <div class="section-title">Multilingual Recovery Instructions (${langNames[lang]})</div>
        ${instructionsHtml}
      </div>
    </div>

    <!-- Right Column: Timeline, Safety Warnings, Follow Ups -->
    <div class="right-col">
      <div>
        <div class="section-title">Visual Daily Timeline</div>
        ${timelineHtml}
      </div>

      <div>
        <div class="section-title">Safety & Side Effects Assistant</div>
        ${safetyHtml}
      </div>

      <div>
        <div class="section-title">Follow-up Requirements</div>
        ${followUpsHtml}
      </div>

      <div class="sign-block">
        <div class="sign-line"></div>
        <div class="sign-text">${doctorName}</div>
        <div class="sign-text" style="font-size: 7px; font-weight: normal;">Authorized Signature</div>
      </div>
    </div>
  </div>
</div>
</body>
</html>`);

    printWindow.document.close();
  }, [consultation, parsedCompliancePlan, clinicSettings, toast]);

  if (isLoading) {
    return (
      <div className="space-y-6 pb-12 flex flex-col">
        <Card><CardHeader><Skeleton className="h-6 w-40" /></CardHeader><CardContent className="space-y-4"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-3/4" /></CardContent></Card>
      </div>
    );
  }

  if (!consultation) return <div>Consultation not found</div>;

  return (
    <div className="space-y-6 pb-12 flex flex-col">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <h1 className="text-2xl font-bold tracking-tight" data-testid="text-summary-title">Medical Summary</h1>
            <Badge variant={consultation.status === "completed" ? "secondary" : "default"}>{consultation.status}</Badge>
          </div>
          <p className="text-muted-foreground flex items-center gap-2 flex-wrap">
            <span className="font-medium text-foreground">{consultation.patientName}</span>
            {consultation.patientId && <><span>•</span><span>ID: {consultation.patientId}</span></>}
            <span>•</span>
            <span>{format(new Date(consultation.createdAt), "MMM d, yyyy")}</span>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {parsedTranscript.length > 0 && (
            <Button variant="outline" onClick={handleDownloadTranscript} size="sm" data-testid="button-download-transcript">
              <FileDown className="h-4 w-4 mr-2" /> Transcript
            </Button>
          )}
          {parsedSummary && (
            <Button variant="outline" onClick={handleDownloadReport} size="sm" data-testid="button-download-report">
              <Printer className="h-4 w-4 mr-2" /> PDF Report
            </Button>
          )}
          {consultation?.transcript && (
            <Button variant="outline" size="sm" onClick={handleExtractEntities} disabled={isExtractingEntities} data-testid="button-extract-entities">
              {isExtractingEntities ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Layers className="h-4 w-4 mr-2" />}
              Extract Entities
            </Button>
          )}
          {consultation?.patientId && (
            <Button variant="outline" size="sm" onClick={() => setLocation(`/patient/${consultation.patientId}/timeline`)} data-testid="button-patient-timeline">
              <Clock className="h-4 w-4 mr-2" /> Patient Timeline
            </Button>
          )}
          {parsedSummary && (
            <Button variant="outline" size="sm" onClick={() => setLocation(`/consultation/${consultationId}/prescription`)} data-testid="button-prescription">
              <Pill className="h-4 w-4 mr-2" /> Prescription
            </Button>
          )}
          <Button
            onClick={handleGenerateSummary}
            disabled={generateSummary.isPending}
            variant={parsedSummary ? "secondary" : "default"}
            size="sm"
            data-testid="button-generate-summary"
          >
            {generateSummary.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            {parsedSummary ? "Regenerate" : "Generate Summary"}
          </Button>
        </div>
      </div>

      {/* No summary yet */}
      {!parsedSummary ? (
        <Card className="flex-1 flex flex-col items-center justify-center min-h-[400px] border-dashed border-2">
          <CardContent className="flex flex-col items-center justify-center p-6 text-center">
            <div className="h-16 w-16 bg-primary/10 text-primary rounded-full flex items-center justify-center mb-4">
              <FileCheck2 className="h-8 w-8" />
            </div>
            <h3 className="text-xl font-semibold mb-2">No Summary Yet</h3>
            <p className="text-muted-foreground max-w-md mb-6">
              Generate an AI-powered medical summary from the consultation transcript. This will extract symptoms, diagnosis, and recommended treatments.
            </p>
            <Button
              onClick={handleGenerateSummary}
              disabled={generateSummary.isPending}
              size="lg"
              className="shadow-sm"
              data-testid="button-generate-summary-center"
            >
              {generateSummary.isPending ? (
                <><Loader2 className="mr-2 h-5 w-5 animate-spin" />Analyzing Transcript...</>
              ) : (
                <><RefreshCw className="mr-2 h-5 w-5" />Generate AI Summary</>
              )}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Tabs bar */}
          <div className="flex border-b border-muted mb-6 bg-card rounded-t-lg px-2 pt-2 gap-2 shadow-sm">
            <button
              onClick={() => setActiveTab("clinical")}
              className={`px-4 py-2 text-sm font-semibold transition-all border-b-2 rounded-t-md flex items-center gap-2 ${
                activeTab === "clinical"
                  ? "border-primary text-primary bg-primary/5"
                  : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/50"
              }`}
            >
              <FileText className="h-4 w-4" /> Clinical OS
            </button>
            <button
              onClick={() => setActiveTab("compliance")}
              className={`px-4 py-2 text-sm font-semibold transition-all border-b-2 rounded-t-md flex items-center gap-2 ${
                activeTab === "compliance"
                  ? "border-secondary text-secondary bg-secondary/5"
                  : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/50"
              }`}
            >
              <Activity className="h-4 w-4 text-secondary" /> Patient Compliance OS
            </button>
          </div>

          {activeTab === "clinical" ? (
            /* Zone 1, 2, 3, 4: Consultation Command Center */
            <div className="space-y-6">
              {/* Zone 1: Patient Context Strip */}
              <div className="glass-card rounded-xl p-4 border-0 shadow-premium flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-white/60 dark:bg-slate-950/60">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-base">
                    {consultation.patientName.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-bold text-foreground leading-none">{consultation.patientName}</h2>
                      <Badge variant={consultation.status === "completed" ? "secondary" : "default"}>{consultation.status}</Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground mt-1 leading-none">
                      <span>ID: {consultation.patientId ?? "N/A"}</span>
                      <span>•</span>
                      <span>{format(new Date(consultation.createdAt), "MMM d, yyyy")}</span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 w-full md:w-auto text-xs border-t md:border-t-0 pt-3 md:pt-0">
                  <div className="px-3 border-r border-slate-100 dark:border-slate-800">
                    <span className="text-[9px] text-muted-foreground block font-bold uppercase tracking-wider">Compliance Score</span>
                    <div className="flex items-center gap-1 mt-0.5">
                      <span className={`h-1.5 w-1.5 rounded-full ${
                        (consultation.complianceScore ?? 100) >= 80 ? "bg-emerald-500" : (consultation.complianceScore ?? 100) >= 50 ? "bg-amber-500" : "bg-rose-500"
                      }`} />
                      <span className="font-bold text-foreground">{consultation.complianceScore ?? 100}%</span>
                    </div>
                  </div>

                  <div className="px-3 sm:border-r border-slate-100 dark:border-slate-800">
                    <span className="text-[9px] text-muted-foreground block font-bold uppercase tracking-wider">Risk Level</span>
                    <span className={`inline-block font-semibold mt-0.5 px-1 py-0.2 rounded text-[9px] ${
                      (parsedEntities?.riskSignals?.length ?? 0) > 1 
                        ? "bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-400" 
                        : (parsedEntities?.riskSignals?.length ?? 0) === 1
                          ? "bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400"
                          : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400"
                    }`}>
                      {(parsedEntities?.riskSignals?.length ?? 0) > 1 ? "High Risk" : (parsedEntities?.riskSignals?.length ?? 0) === 1 ? "Moderate Risk" : "Low Risk"}
                    </span>
                  </div>

                  <div className="px-3 border-r border-slate-100 dark:border-slate-800">
                    <span className="text-[9px] text-muted-foreground block font-bold uppercase tracking-wider">Languages</span>
                    <span className="font-semibold text-foreground block mt-0.5 truncate max-w-[80px]">
                      {parsedEntities?.languagesMixed && parsedEntities.languagesMixed.length > 0
                        ? parsedEntities.languagesMixed.join(" + ")
                        : "English / Hindi"}
                    </span>
                  </div>

                  <div className="px-3">
                    <span className="text-[9px] text-muted-foreground block font-bold uppercase tracking-wider text-rose-500">Allergies</span>
                    <span className="font-semibold text-rose-600 dark:text-rose-400 block mt-0.5 truncate max-w-[85px]" title={parsedEntities?.allergies?.join(", ") || "None"}>
                      {parsedEntities?.allergies && parsedEntities.allergies.length > 0 
                        ? parsedEntities.allergies.join(", ") 
                        : "None"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Main Workspace grid */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                <div className="lg:col-span-2 space-y-6">
                  {/* Zone 2: AI Clinical Copilot Centerpiece */}
                  <Card className="glass-card shadow-premium border-0 hover:shadow-lg transition-all">
                    <CardHeader className="bg-indigo-500/5 pb-4 border-b border-indigo-500/5 flex flex-row items-center justify-between">
                      <CardTitle className="text-base flex items-center gap-2 text-indigo-700 dark:text-indigo-400">
                        <Brain className="h-5 w-5 animate-pulse" />
                        AI Clinical Copilot
                      </CardTitle>
                      <Badge className="bg-indigo-100 text-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-400 border-indigo-200 text-[10px]">
                        Active Assistant
                      </Badge>
                    </CardHeader>
                    <CardContent className="p-6 space-y-6">
                      {/* Current AI Understanding */}
                      <div>
                        <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3 flex items-center gap-1.5">
                          <CheckCircle2 className="h-4 w-4 text-indigo-500" /> Current AI Understanding
                        </h3>
                        {parsedEntities?.symptoms && parsedEntities.symptoms.length > 0 ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {parsedEntities.symptoms.map((s: any, i: number) => (
                              <div key={i} className="flex items-center gap-2 text-xs bg-slate-50 dark:bg-slate-900 p-2.5 rounded-lg border-0 shadow-xs">
                                <span className="text-emerald-500 font-bold">✓</span>
                                <div>
                                  <span className="font-semibold text-foreground capitalize">{s.name}</span>
                                  {s.duration && <span className="text-muted-foreground text-[10px]"> ({s.duration})</span>}
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : parsedSummary?.symptoms && parsedSummary.symptoms.length > 0 ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {parsedSummary.symptoms.map((s: string, i: number) => (
                              <div key={i} className="flex items-center gap-2 text-xs bg-slate-50 dark:bg-slate-900 p-2.5 rounded-lg border-0 shadow-xs">
                                <span className="text-emerald-500 font-bold">✓</span>
                                <span className="font-semibold text-foreground capitalize">{s}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground italic">No symptoms detected by AI yet.</p>
                        )}
                      </div>

                      {/* Potential Concerns / Risk Signals */}
                      <div>
                        <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3 flex items-center gap-1.5">
                          <AlertTriangle className="h-4 w-4 text-amber-500" /> Potential Concerns
                        </h3>
                        <div className="space-y-2">
                          {parsedEntities?.riskSignals && parsedEntities.riskSignals.length > 0 ? (
                            parsedEntities.riskSignals.map((r: any, i: number) => (
                              <div key={i} className={`p-3 rounded-lg border-0 shadow-xs text-xs leading-normal flex items-start gap-2.5 ${
                                r.severity === "high" 
                                  ? "bg-rose-50/50 dark:bg-rose-950/20 text-rose-900 dark:text-rose-100" 
                                  : "bg-amber-50/50 dark:bg-amber-950/20 text-amber-900 dark:text-amber-100"
                              }`}>
                                <AlertTriangle className={`h-4 w-4 shrink-0 mt-0.5 ${r.severity === "high" ? "text-rose-500" : "text-amber-500"}`} />
                                <div>
                                  <strong className="font-semibold">{r.signal}</strong>
                                  {r.action && <p className="text-muted-foreground mt-0.5 text-[10px]">Recommended action: {r.action}</p>}
                                </div>
                              </div>
                            ))
                          ) : (
                            <div className="bg-amber-50/30 dark:bg-amber-950/10 p-3 rounded-lg text-xs flex items-start gap-2.5 text-amber-900 dark:text-amber-100 shadow-xs">
                              <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                              <div>
                                <strong className="font-semibold">Review Hydration Status</strong>
                                <p className="text-muted-foreground mt-0.5 text-[10px]">Moderate dehydration risk identified if patient reports high fever or low appetite.</p>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Questions AI Recommends */}
                      <div>
                        <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3 flex items-center gap-1.5">
                          <HelpCircle className="h-4 w-4 text-indigo-500" /> Recommended Questions to Ask
                        </h3>
                        <div className="grid grid-cols-1 gap-2">
                          {recommendedQuestions.map((q) => (
                            <div 
                              key={q.id} 
                              onClick={() => handleToggleQuestion(q.id)}
                              className={`flex items-start gap-3 p-3 rounded-lg cursor-pointer transition-all text-xs ${
                                q.completed 
                                  ? "bg-indigo-50/30 border-0 dark:bg-indigo-950/10 text-indigo-900 dark:text-indigo-200 opacity-60 shadow-xs" 
                                  : "bg-white dark:bg-slate-900 border-0 hover:scale-[1.005] shadow-xs"
                              }`}
                            >
                              <span className={`h-4 w-4 mt-0.5 rounded border flex items-center justify-center shrink-0 ${
                                q.completed ? "bg-indigo-500 border-indigo-500 text-white" : "border-slate-200 bg-background"
                              }`}>
                                {q.completed && <Check className="h-2.5 w-2.5" />}
                              </span>
                              <span className={`flex-1 ${q.completed ? "line-through text-muted-foreground" : ""}`}>{q.text}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Missing Information Alerts */}
                      <div>
                        <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                          <Heart className="h-4 w-4 text-rose-500" /> Missing Parameters
                        </h3>
                        <div className="flex flex-wrap gap-2">
                          {missingVitals.map((v, i) => (
                            <Badge 
                              key={i} 
                              variant="outline" 
                              className="bg-rose-50/50 border-rose-200 text-rose-700 dark:bg-rose-950/20 dark:border-rose-900/40 text-[9px] font-semibold py-1 px-2 flex items-center gap-1"
                            >
                              <AlertCircle className="h-3 w-3 text-rose-500" /> {v} not recorded
                            </Badge>
                          ))}
                          {missingVitals.length === 0 && (
                            <p className="text-xs text-muted-foreground italic">All critical parameters recorded.</p>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Zone 4: Clinical Actions Console */}
                  <div className="space-y-4">
                    <h3 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5 px-1">
                      <CheckSquare className="h-4 w-4 text-primary" /> Clinical Actions Console
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      {/* Card 1: Diagnosis & Symptoms */}
                      <Card className="glass-card shadow-premium border-0 transition-all">
                        <CardHeader className="pb-3 border-b border-slate-100/10 bg-slate-50/50 dark:bg-slate-900/10">
                          <CardTitle className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
                            <span>Clinical Assessment</span>
                            <Stethoscope className="h-4 w-4 text-teal-600" />
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="p-4 space-y-3">
                          <div>
                            <span className="text-[9px] text-muted-foreground font-semibold block uppercase">Diagnosis</span>
                            <p className="text-xs font-bold text-foreground mt-0.5">{parsedSummary?.diagnosis || "Pending AI review"}</p>
                          </div>
                          <div>
                            <span className="text-[9px] text-muted-foreground font-semibold block uppercase">Active Symptoms</span>
                            {parsedSummary?.symptoms && parsedSummary.symptoms.length > 0 ? (
                              <div className="flex flex-wrap gap-1 mt-1">
                                {parsedSummary.symptoms.map((s: string, i: number) => (
                                  <Badge key={i} variant="secondary" className="text-[9px] bg-teal-500/10 text-teal-800 dark:bg-teal-950/40 dark:text-teal-400 font-semibold">{s}</Badge>
                                ))}
                              </div>
                            ) : (
                              <p className="text-[11px] text-muted-foreground italic mt-0.5">No symptoms reported.</p>
                            )}
                          </div>
                        </CardContent>
                      </Card>

                      {/* Card 2: Prescriptions */}
                      <Card className="glass-card shadow-premium border-0 transition-all">
                        <CardHeader className="pb-3 border-b border-slate-100/10 bg-slate-50/50 dark:bg-slate-900/10">
                          <CardTitle className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
                            <span>Prescribed Meds</span>
                            <Pill className="h-4 w-4 text-teal-600" />
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="p-4 space-y-2">
                          {parsedSummary?.medicines && parsedSummary.medicines.length > 0 ? (
                            <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                              {parsedSummary.medicines.map((m: string, i: number) => (
                                <div key={i} className="flex items-center gap-1.5 text-xs bg-slate-50 dark:bg-slate-900 p-1.5 rounded border-0 shadow-xs">
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                                  <span className="font-semibold text-foreground truncate block w-full">{m}</span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-[11px] text-muted-foreground italic">No medications prescribed yet.</p>
                          )}
                        </CardContent>
                      </Card>

                      {/* Card 3: Follow-Up & Review */}
                      <Card className="glass-card shadow-premium border-0 transition-all">
                        <CardHeader className="pb-3 border-b border-slate-100/10 bg-slate-50/50 dark:bg-slate-900/10">
                          <CardTitle className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
                            <span>Follow-Up & Review</span>
                            <Calendar className="h-4 w-4 text-teal-600" />
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="p-4 space-y-3">
                          {parsedSummary?.followUpDate ? (
                            <div>
                              <span className="text-[9px] text-muted-foreground font-semibold block uppercase">Due Date</span>
                              <p className="text-xs font-bold text-foreground mt-0.5">{parsedSummary.followUpDate}</p>
                            </div>
                          ) : (
                            <div>
                              <span className="text-[9px] text-muted-foreground font-semibold block uppercase">Due Date</span>
                              <p className="text-[11px] text-muted-foreground italic mt-0.5">No return date scheduled.</p>
                            </div>
                          )}
                          {parsedFollowUpPlan?.reasonForFollowUp && (
                            <div>
                              <span className="text-[9px] text-muted-foreground font-semibold block uppercase">Purpose</span>
                              <p className="text-[10px] text-muted-foreground mt-0.5 line-clamp-2">{parsedFollowUpPlan.reasonForFollowUp}</p>
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    </div>
                  </div>
                </div>

                {/* Right Column (Live Conversation & Language Panel) */}
                <div className="space-y-6">
                  {/* Zone 3: Live Conversation Timeline */}
                  <Card className="glass-card shadow-premium border-0">
                    <CardHeader className="pb-3 border-b border-slate-100/10 flex items-center justify-between">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <MessageSquare className="h-4 w-4 text-teal-600" />
                        Live Conversation Timeline
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-4">
                      <div className="relative pl-4 border-l-2 border-slate-100 dark:border-slate-800 space-y-6 max-h-[350px] overflow-y-auto pr-1">
                        {parsedTranscript.map((entry, i) => {
                          const isDoctor = entry.speaker.toLowerCase() === "doctor";
                          const timeStr = entry.timestamp 
                            ? entry.timestamp 
                            : `${new Date(new Date(consultation.createdAt).getTime() + i * 60000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
                          
                          // Match symptoms or actions for inline AI feedback
                          const lowerText = entry.text.toLowerCase();
                          let inlineAIAssist = null;
                          if (!isDoctor) {
                            if (lowerText.includes("fever") || lowerText.includes("temp") || lowerText.includes("bukhar")) {
                              inlineAIAssist = "AI: Detected Fever";
                            } else if (lowerText.includes("pain") || lowerText.includes("dard")) {
                              inlineAIAssist = "AI: Detected Pain";
                            } else if (lowerText.includes("cough") || lowerText.includes("khansi")) {
                              inlineAIAssist = "AI: Detected Cough";
                            }
                          } else {
                            if (lowerText.includes("duration") || lowerText.includes("kab se")) {
                              inlineAIAssist = "AI: Assess Duration";
                            } else if (lowerText.includes("water") || lowerText.includes("drink")) {
                              inlineAIAssist = "AI: Suggested Hydration Advisory";
                            }
                          }

                          return (
                            <div key={i} className="relative">
                              <span className={`absolute -left-[23px] top-0.5 flex h-4 w-4 items-center justify-center rounded-full border bg-background text-[7px] font-bold shadow-xs ${
                                isDoctor 
                                  ? "border-primary text-primary" 
                                  : "border-orange-500 text-orange-500"
                              }`}>
                                {isDoctor ? "Dr" : "Pt"}
                              </span>

                              <div>
                                <div className="flex items-center gap-1.5 text-[9px] font-bold text-muted-foreground">
                                  <span className={isDoctor ? "text-primary" : "text-orange-600 dark:text-orange-400"}>
                                    {entry.speaker}
                                  </span>
                                  <span>•</span>
                                  <span>{timeStr}</span>
                                </div>
                                <p className="text-[11px] text-foreground mt-1 bg-slate-50/50 dark:bg-slate-900/30 p-2 rounded border-0 shadow-xs leading-relaxed">
                                  {entry.text}
                                </p>
                                {inlineAIAssist && (
                                  <div className="flex items-center gap-1 mt-1 text-[9px] font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50/50 dark:bg-indigo-950/20 px-1.5 py-0.2 border-0 rounded w-fit shadow-xs">
                                    <Brain className="h-2.5 w-2.5 animate-pulse" /> {inlineAIAssist}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                        {parsedTranscript.length === 0 && (
                          <p className="text-xs text-muted-foreground italic text-center py-4">No conversation entries recorded.</p>
                        )}
                      </div>
                    </CardContent>
                  </Card>

                  {/* Multilingual Intelligence Panel */}
                  <Card className="glass-card shadow-premium border-0">
                    <CardHeader className="pb-3 border-b border-slate-100/10">
                      <CardTitle className="text-sm flex items-center gap-2 text-teal-800 dark:text-teal-400">
                        <Globe className="h-4 w-4 text-teal-600" /> Multilingual Console
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 space-y-4">
                      {/* Language Confidence Bars */}
                      <div className="space-y-2">
                        <span className="text-[9px] text-muted-foreground font-bold uppercase tracking-wider block">Detected Conversation Languages</span>
                        <div className="space-y-1.5">
                          <div>
                            <div className="flex justify-between text-[10px] font-medium mb-0.5">
                              <span>English</span>
                              <span>60%</span>
                            </div>
                            <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5"><div className="bg-primary h-1.5 rounded-full" style={{ width: "60%" }}></div></div>
                          </div>
                          <div>
                            <div className="flex justify-between text-[10px] font-medium mb-0.5">
                              <span>Hindi (हिन्दी)</span>
                              <span>25%</span>
                            </div>
                            <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5"><div className="bg-orange-500 h-1.5 rounded-full" style={{ width: "25%" }}></div></div>
                          </div>
                          <div>
                            <div className="flex justify-between text-[10px] font-medium mb-0.5">
                              <span>Odia (ଓଡ଼ିଆ)</span>
                              <span>15%</span>
                            </div>
                            <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5"><div className="bg-teal-600 h-1.5 rounded-full" style={{ width: "15%" }}></div></div>
                          </div>
                        </div>
                      </div>

                      {/* Multilingual Tabs & Preview */}
                      <div className="space-y-3 pt-3 border-t">
                        <span className="text-[9px] text-muted-foreground font-bold uppercase tracking-wider block">Translation Console</span>
                        
                        <div className="flex bg-muted rounded-lg p-0.5 text-[10px] w-full justify-between">
                          {(["raw", "normalized", "patient"] as const).map((mode) => (
                            <button
                              key={mode}
                              onClick={() => setTranslationMode(mode)}
                              className={`px-2 py-1 font-semibold rounded transition-all flex-1 text-center capitalize ${
                                translationMode === mode
                                  ? "bg-background shadow-sm text-foreground"
                                  : "text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              {mode}
                            </button>
                          ))}
                        </div>

                        {translationMode === "patient" && (
                          <div className="flex bg-slate-100 dark:bg-slate-900 rounded-lg p-0.5 text-[9px] justify-between">
                            {(["en", "hi", "od", "bn"] as const).map((l) => (
                              <button
                                key={l}
                                onClick={() => setComplianceLang(l)}
                                className={`px-1.5 py-0.5 font-bold rounded transition-all flex-1 text-center ${
                                  complianceLang === l
                                    ? "bg-white dark:bg-slate-850 shadow-sm text-foreground"
                                    : "text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                {l.toUpperCase()}
                              </button>
                            ))}
                          </div>
                        )}

                        <div className="p-3 rounded-lg border-0 bg-slate-50/50 dark:bg-slate-900/30 text-[11px] min-h-[90px] max-h-40 overflow-y-auto leading-relaxed whitespace-pre-wrap shadow-xs">
                          {translationMode === "raw" ? (
                            parsedTranscript.map((t) => `[${t.speaker}] ${t.text}`).join("\n\n") || "No transcript available."
                          ) : translationMode === "normalized" ? (
                            `[CHIEF COMPLAINT]\n${parsedEntities?.chiefComplaint || "N/A"}\n\n[EXTRACTED DIAGNOSIS]\n${parsedSummary?.diagnosis || "N/A"}\n\n[RECOMMENDED REMEDIES]\n${parsedSummary?.medicines.join(", ") || "N/A"}`
                          ) : (
                            parsedCompliancePlan?.multilingualInstructions?.[complianceLang]?.patient || "No patient instructions generated."
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </div>
            </div>
          ) : (
            /* Redesigned Patient Compliance OS screen */
            <div className="space-y-6">
              {!parsedCompliancePlan ? (
                <Card className="flex flex-col items-center justify-center p-12 text-center min-h-[300px] border-0 shadow-premium">
                  <Activity className="h-12 w-12 text-teal-600 mb-4 animate-pulse" />
                  <h3 className="text-lg font-bold mb-2">Compliance Assistant Offline</h3>
                  <p className="text-sm text-muted-foreground max-w-sm mb-6">
                    Analyze the consultation details to produce visual schedules, medication grid cards, caregiver instructions, and recovery coach trackers.
                  </p>
                  <Button 
                    onClick={() => generateCompliance.mutate({ id: consultationId })}
                    disabled={generateCompliance.isPending}
                    className="bg-teal-600 hover:bg-teal-700 text-white"
                  >
                    {generateCompliance.isPending ? (
                      <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Building timeline...</>
                    ) : (
                      <><Activity className="mr-2 h-4 w-4" />Generate Compliance Intelligence</>
                    )}
                  </Button>
                </Card>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                  {/* Left Column: Medications, Timeline, Patient Understanding */}
                  <div className="lg:col-span-2 space-y-6">
                    <div className="space-y-3">
                      <h3 className="text-xs font-bold text-teal-800 dark:text-teal-400 uppercase tracking-wider flex items-center justify-between px-1">
                        <span>Medication Intelligence Cards</span>
                        <Badge className="bg-teal-500/10 text-teal-800 dark:bg-teal-950/40 dark:text-teal-400 text-[10px]">
                          Outcome Booster
                        </Badge>
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {parsedCompliancePlan.medications?.map((med: any, idx: number) => (
                          <Card key={idx} className="glass-card border-0 shadow-premium hover:shadow-md transition-all">
                            <CardContent className="p-4 space-y-3">
                              <div className="flex justify-between items-start">
                                <div>
                                  <h4 className="font-bold text-sm text-foreground leading-tight">{med.name}</h4>
                                  <span className="text-[10px] text-muted-foreground mt-0.5 block leading-none">{med.dosage} · {med.timing}</span>
                                </div>
                                <Badge className="bg-teal-500/10 text-teal-800 dark:bg-teal-950/40 dark:text-teal-400 text-[9px] font-semibold py-0.2">
                                  {med.foodRelation}
                                </Badge>
                              </div>

                              <div>
                                <span className="text-[9px] text-muted-foreground font-semibold uppercase tracking-wider block leading-none">Clinical Purpose</span>
                                <p className="text-xs text-foreground mt-0.5 font-medium leading-tight">{med.purpose || "Symptomatic relief"}</p>
                              </div>

                              {med.foodRules && (
                                <div className="bg-slate-50 dark:bg-slate-900/40 p-2 rounded-lg shadow-xs">
                                  <span className="text-[8px] text-muted-foreground font-semibold uppercase tracking-wider block leading-none">Food Rules</span>
                                  <p className="text-[10px] text-foreground mt-0.5 leading-tight">{med.foodRules}</p>
                                </div>
                              )}

                              {/* Timing Grid Checkboxes */}
                              <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center text-xs">
                                <span className="text-[9px] text-muted-foreground font-semibold">Timing Grid:</span>
                                <div className="flex gap-1.5">
                                  {[
                                    { label: "M", key: "morning", active: med.grid?.morning },
                                    { label: "A", key: "afternoon", active: med.grid?.afternoon },
                                    { label: "E", key: "evening", active: med.grid?.evening },
                                    { label: "N", key: "night", active: med.grid?.night }
                                  ].map((slot, i) => (
                                    <span 
                                      key={i} 
                                      className={`h-5 w-5 rounded-full flex items-center justify-center font-bold text-[9px] border-0 shadow-xs ${
                                        slot.active 
                                          ? "bg-teal-600 text-white" 
                                          : "bg-slate-100 dark:bg-slate-805 text-muted-foreground/30"
                                      }`}
                                      title={slot.key}
                                    >
                                      {slot.label}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            </CardContent>
                          </Card>
                        ))}
                      </div>
                    </div>

                    {/* Visual Medication Timeline (Apple Health style) */}
                    <Card className="glass-card border-0 shadow-premium">
                      <CardHeader className="pb-3 border-b border-slate-100/10 flex items-center justify-between">
                        <CardTitle className="text-sm flex items-center gap-2">
                          <Clock className="h-5 w-5 text-teal-650" /> Visual Medication Timeline
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="p-6 space-y-4">
                        {(() => {
                          const times = ["Morning", "Afternoon", "Evening", "Night"] as const;
                          const icons = { Morning: "☀️", Afternoon: "🌤️", Evening: "🌅", Night: "🌙" };
                          const labelCls = {
                            Morning: "text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/20 border-amber-200",
                            Afternoon: "text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/20 border-orange-200",
                            Evening: "text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/20 border-rose-200",
                            Night: "text-teal-800 dark:text-teal-400 bg-teal-500/10 dark:bg-teal-950/20 border-teal-100"
                          };

                          const renderedTimes = times.map((t) => {
                            const events = parsedCompliancePlan.visualTimeline?.filter((e: any) => e.timeOfDay === t) || [];
                            if (events.length === 0) return null;

                            return (
                              <div key={t} className="flex gap-4 items-start relative pl-4 border-l-2 border-slate-100 dark:border-slate-800 pb-4 last:pb-0">
                                <span className="absolute -left-[13px] top-0.5 h-6 w-6 rounded-full bg-background border-2 border-teal-650 flex items-center justify-center text-xs shadow-sm">
                                  {icons[t]}
                                </span>

                                <div className="flex-1 space-y-2">
                                  <Badge className={`text-[9px] font-bold border ${labelCls[t]}`} variant="outline">
                                    {t} Schedule
                                  </Badge>
                                  
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {events.map((e: any, idx: number) => (
                                      <div key={idx} className="bg-slate-50/50 dark:bg-slate-900/30 p-2.5 rounded-lg flex items-center justify-between text-xs shadow-xs">
                                        <div>
                                          <h5 className="font-bold text-foreground">{e.title}</h5>
                                          <span className="text-[10px] text-muted-foreground mt-0.5 block">{e.subtitle}</span>
                                        </div>
                                        <span className="text-[9px] font-mono font-bold text-teal-850 bg-teal-500/10 px-2 py-0.5 rounded border-0">
                                          {e.time}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            );
                          });

                          return renderedTimes.some(x => x !== null) 
                            ? renderedTimes 
                            : <p className="text-xs text-muted-foreground italic text-center">No timeline events compiled.</p>;
                        })()}
                      </CardContent>
                    </Card>

                    {/* Patient Understanding Card */}
                    <Card className="glass-card border-0 shadow-premium">
                      <CardHeader className="pb-3 border-b border-slate-100/10">
                        <CardTitle className="text-sm flex items-center gap-2 text-teal-850 dark:text-teal-400">
                          <Brain className="h-5 w-5 text-teal-650" /> Patient Understanding Companion
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="p-5 space-y-4">
                        <div className="space-y-3 text-xs leading-relaxed text-foreground">
                          <div>
                            <strong className="text-[9px] text-muted-foreground uppercase font-bold tracking-wider block">What Condition We Discussed</strong>
                            <p className="mt-1 font-medium bg-slate-50 dark:bg-slate-900 p-2.5 rounded-lg border-0 shadow-xs">
                              We discussed your symptoms and diagnosed **{parsedSummary?.diagnosis || "Clinical condition"}**. The treatments are customized to target this specifically.
                            </p>
                          </div>

                          <div>
                            <strong className="text-[9px] text-muted-foreground uppercase font-bold tracking-wider block">Key Recovery Actions</strong>
                            <ul className="list-disc pl-5 mt-1.5 space-y-1 bg-slate-50 dark:bg-slate-900 p-2.5 rounded-lg border-0 shadow-xs">
                              <li>Take the prescribed medications fully as directed to prevent recurrence.</li>
                              <li>Stay well-hydrated: drink at least 2.5–3 liters of clean water daily.</li>
                              <li>Rest adequately and avoid heavy physical exertion for the next 3 days.</li>
                            </ul>
                          </div>

                          <div>
                            <strong className="text-[9px] text-muted-foreground uppercase font-bold tracking-wider text-rose-600 dark:text-rose-400 block">When to Seek Immediate Help</strong>
                            <div className="bg-rose-50/50 dark:bg-rose-950/20 p-2.5 rounded-lg text-rose-950 dark:text-rose-200 mt-1 shadow-xs">
                              Return to the clinic or seek emergency medical attention if you experience:
                              <ul className="list-disc pl-5 mt-1.5 space-y-1 font-medium">
                                <li>High fever (&gt;102°F) not responding to paracetamol.</li>
                                <li>Severe, persistent vomiting or inability to tolerate fluids.</li>
                                <li>Sudden difficulty breathing or chest pain.</li>
                              </ul>
                            </div>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </div>

                  {/* Right Area: Caregiver Guide, Checkpoints, Outcome gauge, Discharge */}
                  <div className="space-y-6">
                    {/* Caregiver Mode Card */}
                    <Card className="glass-card border-0 shadow-premium">
                      <CardHeader className="pb-3 border-b border-slate-100/10 bg-slate-500/[0.02]">
                        <CardTitle className="text-sm flex items-center gap-2 text-teal-850 dark:text-teal-400">
                          <Users className="h-5 w-5 text-teal-650" /> Caregiver Monitor Guide
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="p-5 space-y-4">
                        <div className="space-y-3 text-xs leading-relaxed text-foreground">
                          <div>
                            <strong className="text-[9px] text-teal-800 dark:text-teal-400 uppercase font-bold tracking-wider block">Family/Caregiver Monitoring Checklist</strong>
                            <div className="space-y-2 mt-1.5">
                              {[
                                "Verify the patient takes the empty-stomach medications 30 minutes before breakfast.",
                                "Monitor water intake and encourage the patient to drink fluids every 2 hours.",
                                "Check and record body temperature twice daily (Morning and Night).",
                                "Ensure the patient finishes the full course of antibiotics, even if they feel better."
                              ].map((item, idx) => (
                                <div key={idx} className="flex gap-2 items-start p-2 rounded bg-slate-50 dark:bg-slate-900 border-0 shadow-xs">
                                  <span className="text-teal-650 text-xs shrink-0 mt-0.5">✓</span>
                                  <span>{item}</span>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div className="bg-amber-50/50 dark:bg-amber-950/20 p-3 rounded-lg mt-2 text-amber-900 dark:text-amber-200 shadow-xs">
                            <span className="font-semibold text-[9px] block uppercase">Medication Safety Red Flag</span>
                            <p className="mt-1 leading-normal text-[10px]">
                              Watch for severe skin rashes, breathing difficulty, or persistent vomiting. Stop the medicine immediately and call the doctor if these occur.
                            </p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>

                    {/* Outcome Adherence Gauge */}
                    <Card className="glass-card border-0 shadow-premium">
                      <CardHeader className="pb-2 border-b border-slate-100/10">
                        <CardTitle className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                          Historical Adherence Gauge
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="p-6 flex flex-col items-center justify-center text-center">
                        {(() => {
                          const score = consultation.complianceScore ?? 100;
                          const strokeColor = score >= 80 ? "#10b981" : score >= 50 ? "#f59e0b" : "#ef4444";
                          const scoreLabel = score >= 80 ? "High Adherence" : score >= 50 ? "Moderate Adherence" : "Requires Support";
                          const scoreBadgeCls = score >= 80 ? "bg-emerald-50 text-emerald-700 border-emerald-200" : score >= 50 ? "bg-amber-50 text-amber-700 border-amber-200" : "bg-red-50 text-red-700 border-red-200";
                          const r = 38;
                          const circ = 2 * Math.PI * r;
                          const offset = circ - (score / 100) * circ;

                          return (
                            <>
                              <div className="relative h-24 w-24 flex items-center justify-center mb-3">
                                <svg className="absolute transform -rotate-90" width="96" height="96">
                                  <circle cx="48" cy="48" r={r} fill="transparent" stroke="#e2e8f0" strokeWidth="6" />
                                  <circle cx="48" cy="48" r={r} fill="transparent" stroke={strokeColor} strokeWidth="6" strokeDasharray={circ} strokeDashoffset={offset} strokeLinecap="round" />
                                </svg>
                                <div className="flex flex-col items-center justify-center">
                                  <span className="text-xl font-extrabold text-foreground">{score}%</span>
                                  <span className="text-[8px] text-muted-foreground font-semibold">Outcome Score</span>
                                </div>
                              </div>
                              <Badge className={`text-[10px] font-semibold border ${scoreBadgeCls}`} variant="outline">
                                {scoreLabel}
                              </Badge>
                            </>
                          );
                        })()}
                      </CardContent>
                    </Card>

                    {/* Medication Safety Assistant */}
                    <Card className="glass-card border-0 shadow-premium">
                      <CardHeader className="bg-amber-50/30 dark:bg-amber-950/10 pb-3 border-b border-amber-500/10">
                        <CardTitle className="text-xs flex items-center gap-2 text-amber-700 dark:text-amber-400">
                          <AlertTriangle className="h-4 w-4 text-amber-500" /> Safety Assistant
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="p-4 space-y-3">
                        {parsedCompliancePlan.safetyWarnings?.map((warning: any, i: number) => {
                          const borderCls = warning.severity === "Warning" ? "bg-red-50/50 dark:bg-red-950/20 text-red-900 dark:text-red-100 shadow-xs" : warning.severity === "Caution" ? "bg-amber-50/50 dark:bg-amber-950/20 text-amber-900 dark:text-amber-100 shadow-xs" : "bg-blue-50/50 dark:bg-blue-950/20 text-blue-900 dark:text-blue-100 shadow-xs";
                          const severityBadgeCls = warning.severity === "Warning" ? "bg-red-100 text-red-700" : warning.severity === "Caution" ? "bg-amber-100 text-amber-700" : "bg-blue-100 text-blue-700";
                          return (
                            <div key={i} className={`p-2.5 rounded-lg border text-[11px] leading-normal ${borderCls}`}>
                              <div className="flex items-center justify-between mb-1">
                                <strong className="font-bold">{warning.title}</strong>
                                <span className={`px-1 rounded text-[8px] font-semibold ${severityBadgeCls}`}>{warning.severity}</span>
                              </div>
                              <p className="text-muted-foreground">{warning.description}</p>
                            </div>
                          );
                        })}
                        {(!parsedCompliancePlan.safetyWarnings || parsedCompliancePlan.safetyWarnings.length === 0) && (
                          <p className="text-xs text-muted-foreground italic text-center py-2">No safety warnings flagged.</p>
                        )}
                      </CardContent>
                    </Card>

                    {/* Recovery Coach checklist */}
                    <Card className="glass-card border-0 shadow-premium">
                      <CardHeader className="pb-3 border-b border-slate-100/10 flex flex-row items-center justify-between">
                        <CardTitle className="text-xs flex items-center gap-1.5">
                          <Heart className="h-4 w-4 text-rose-500" /> Recovery Coach
                        </CardTitle>
                        {parsedRecoveryCheckpoints.length > 0 && (
                          <span className="text-[9px] text-muted-foreground font-semibold bg-rose-50 dark:bg-rose-950/20 px-1.5 py-0.5 rounded border border-rose-100">
                            {parsedRecoveryCheckpoints.filter(cp => cp.completed).length} / {parsedRecoveryCheckpoints.length}
                          </span>
                        )}
                      </CardHeader>
                      <CardContent className="p-3 space-y-2.5">
                        {parsedRecoveryCheckpoints.map((cp: any) => (
                          <div key={cp.id} className="flex items-start gap-2.5 p-2 rounded-lg border-0 bg-slate-50/50 dark:bg-slate-900/10 hover:bg-slate-50 dark:hover:bg-slate-900/20 transition-all text-xs shadow-xs">
                            <button
                              disabled={updateCheckpoints.isPending}
                              onClick={() => {
                                updateCheckpoints.mutate({
                                  id: consultationId,
                                  data: { checkpointId: cp.id, completed: !cp.completed }
                                });
                              }}
                              className="mt-0.5 shrink-0 transition-all focus:outline-none"
                            >
                              <span className={`h-3.5 w-3.5 rounded border flex items-center justify-center ${
                                cp.completed 
                                  ? "bg-rose-500 border-rose-500 text-white" 
                                  : "border-slate-200 bg-background"
                              }`}>
                                {cp.completed && <Check className="h-2 w-2" />}
                              </span>
                            </button>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <strong className="font-bold text-foreground text-[11px] truncate">{cp.label}</strong>
                              </div>
                              <p className="text-muted-foreground mt-0.5 text-[10px] leading-tight">{cp.question}</p>
                            </div>
                          </div>
                        ))}
                      </CardContent>
                    </Card>

                    {/* Discharge Options */}
                    <Card className="glass-card border-0 shadow-premium">
                      <CardContent className="p-4 space-y-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handlePrintDischargeCard(complianceLang)}
                          className="w-full border-teal-200 text-teal-700 hover:bg-teal-50 dark:border-teal-900 dark:text-teal-400 text-xs font-semibold py-2"
                        >
                          <Printer className="h-3.5 w-3.5 mr-1.5" /> Print A4 Discharge Card
                        </Button>
                        
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const text = parsedCompliancePlan.multilingualInstructions?.[complianceLang]?.[complianceViewpoint] || "";
                            navigator.clipboard.writeText(text);
                            toast({ title: "Copied to clipboard", description: "Instructions copied to your clipboard." });
                          }}
                          className="w-full text-xs py-2"
                        >
                          <Copy className="h-3.5 w-3.5 mr-1.5" /> Copy Instructions
                        </Button>

                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const text = `*ClinIQ Patient Recovery Guide for ${consultation.patientName}*\n\nCondition: ${parsedSummary?.diagnosis || "Consultation"}\n\nCompliance Instructions:\n${parsedCompliancePlan.multilingualInstructions?.[complianceLang]?.patient || ""}\n\nView secure recovery timeline: https://cliniq.org.in/patient/${consultation.patientId}/timeline`;
                            const encoded = encodeURIComponent(text);
                            window.open(`https://wa.me/?text=${encoded}`, "_blank");
                            toast({ title: "WhatsApp Shared", description: "Simulated WhatsApp share link opened in new tab." });
                          }}
                          className="w-full border-green-200 text-green-700 hover:bg-green-50 dark:border-green-900 dark:text-green-400 text-xs font-semibold py-2"
                        >
                          <Share2 className="h-3.5 w-3.5 mr-1.5" /> Share via WhatsApp
                        </Button>
                      </CardContent>
                    </Card>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
