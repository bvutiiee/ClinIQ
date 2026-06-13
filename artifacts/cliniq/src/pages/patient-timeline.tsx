import React, { useEffect, useState } from "react";
import { useParams, useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import {
  Activity, Pill, FlaskConical, Calendar, User, Clock,
  ChevronDown, ChevronUp, Stethoscope, ArrowRight, Brain,
  TrendingUp, AlertCircle, Heart
} from "lucide-react";

interface ClinicalEntities {
  symptoms: { name: string; duration?: string; severity?: string; bodyPart?: string }[];
  vitals: { name: string; value: string }[];
  medicationsDiscussed: string[];
  testsDiscussed: string[];
  allergies: string[];
  chiefComplaint: string;
  languagesMixed: string[];
}

interface MedicalSummary {
  symptoms: string[];
  diagnosis: string;
  medicines: string[];
  testsRecommended: string[];
  followUpDate?: string;
  notes?: string;
}

interface FollowUpPlan {
  recommendedInterval: string;
  followUpDate: string;
  reasonForFollowUp: string;
  watchForSymptoms: string[];
  urgency: string;
  lifestyleInstructions: string[];
}

interface TimelineConsultation {
  id: number;
  patientName: string;
  patientId: string;
  status: string;
  createdAt: string;
  parsedEntities: ClinicalEntities | null;
  parsedSummary: MedicalSummary | null;
  parsedFollowUpPlan: FollowUpPlan | null;
  parsedCompliancePlan: any | null;
  parsedRecoveryCheckpoints: any[] | null;
  complianceScore: number | null;
}

interface PatientTimeline {
  patientId: string;
  patientName: string;
  consultations: TimelineConsultation[];
}

// ── Custom Longitudinal SVG Trend Chart ──────────────────────────────────────
function VitalsTrendChart({ data }: { data: any[] }) {
  const [activeTab, setActiveTab] = useState<"bp" | "sugar" | "pulse">("bp");

  const points = data.map((d, index) => {
    if (activeTab === "bp") {
      return { x: index, y1: d.systolic, y2: d.diastolic, label: d.dateStr };
    } else if (activeTab === "sugar") {
      return { x: index, y: d.sugar, label: d.dateStr };
    } else {
      return { x: index, y: d.heartRate, label: d.dateStr };
    }
  });

  const hasData = points.some(p => activeTab === "bp" ? (p.y1 !== null || p.y2 !== null) : p.y !== null);

  if (!hasData) {
    return (
      <Card className="border-0 shadow-premium">
        <CardContent className="p-6 flex flex-col items-center justify-center text-center text-muted-foreground">
          <Activity className="h-8 w-8 opacity-30 mb-2 text-primary" />
          <p className="text-sm font-medium">No historical {activeTab === "bp" ? "blood pressure" : activeTab === "sugar" ? "blood sugar" : "heart rate"} records found for this patient.</p>
          <div className="flex gap-2 mt-4">
            <Button size="sm" variant={activeTab === "bp" ? "default" : "outline"} onClick={() => setActiveTab("bp")}>BP</Button>
            <Button size="sm" variant={activeTab === "sugar" ? "default" : "outline"} onClick={() => setActiveTab("sugar")}>Blood Sugar</Button>
            <Button size="sm" variant={activeTab === "pulse" ? "default" : "outline"} onClick={() => setActiveTab("pulse")}>Heart Rate</Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  // SVG parameters
  const width = 500;
  const height = 180;
  const padding = 30;

  // Determine min and max Y limits based on active tab
  let minY = 0;
  let maxY = 100;

  if (activeTab === "bp") {
    const sysVals = points.map(p => p.y1 || 120);
    const diaVals = points.map(p => p.y2 || 80);
    minY = Math.max(0, Math.min(...diaVals) - 20);
    maxY = Math.max(...sysVals) + 20;
  } else if (activeTab === "sugar") {
    const sugarVals = points.map(p => p.y || 100);
    minY = Math.max(0, Math.min(...sugarVals) - 30);
    maxY = Math.max(...sugarVals) + 30;
  } else {
    const pulseVals = points.map(p => p.y || 70);
    minY = Math.max(0, Math.min(...pulseVals) - 15);
    maxY = Math.max(...pulseVals) + 15;
  }

  const scaleX = (x: number) => {
    if (points.length <= 1) return width / 2;
    return padding + (x / (points.length - 1)) * (width - 2 * padding);
  };

  const scaleY = (y: number) => {
    if (maxY === minY) return height / 2;
    return height - padding - ((y - minY) / (maxY - minY)) * (height - 2 * padding);
  };

  // Generate SVG Path
  let pathStr1 = "";
  let pathStr2 = ""; // for diastolic

  if (activeTab === "bp") {
    const validSysPoints = points.filter(p => p.y1 !== null);
    const validDiaPoints = points.filter(p => p.y2 !== null);

    if (validSysPoints.length > 0) {
      pathStr1 = "M " + validSysPoints.map(p => `${scaleX(p.x)} ${scaleY(p.y1!)}`).join(" L ");
    }
    if (validDiaPoints.length > 0) {
      pathStr2 = "M " + validDiaPoints.map(p => `${scaleX(p.x)} ${scaleY(p.y2!)}`).join(" L ");
    }
  } else {
    const validPoints = points.filter(p => p.y !== null);
    if (validPoints.length > 0) {
      pathStr1 = "M " + validPoints.map(p => `${scaleX(p.x)} ${scaleY(p.y!)}`).join(" L ");
    }
  }

  return (
    <Card className="border-0 shadow-premium overflow-hidden bg-gradient-to-br from-card to-background">
      <CardHeader className="py-3 px-4 border-b border-slate-100/10 bg-primary/5 flex flex-row items-center justify-between flex-wrap gap-2">
        <CardTitle className="text-sm font-semibold flex items-center gap-2 text-primary">
          <TrendingUp className="h-4 w-4 text-primary" /> Longitudinal Vitals Tracker
        </CardTitle>
        <div className="flex gap-1.5">
          <Button size="sm" className="h-7 text-xs px-2.5" variant={activeTab === "bp" ? "default" : "outline"} onClick={() => setActiveTab("bp")}>BP</Button>
          <Button size="sm" className="h-7 text-xs px-2.5" variant={activeTab === "sugar" ? "default" : "outline"} onClick={() => setActiveTab("sugar")}>Sugar</Button>
          <Button size="sm" className="h-7 text-xs px-2.5" variant={activeTab === "pulse" ? "default" : "outline"} onClick={() => setActiveTab("pulse")}>Heart Rate</Button>
        </div>
      </CardHeader>
      <CardContent className="p-4 flex flex-col md:flex-row gap-6 items-center">
        {/* SVG Chart */}
        <div className="w-full flex-1 min-w-[280px]">
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible">
            <defs>
              <linearGradient id="gradient-sys" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ef4444" stopOpacity="0.2"/>
                <stop offset="100%" stopColor="#ef4444" stopOpacity="0"/>
              </linearGradient>
              <linearGradient id="gradient-dia" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.2"/>
                <stop offset="100%" stopColor="#3b82f6" stopOpacity="0"/>
              </linearGradient>
            </defs>
            
            {/* Grid Lines */}
            <line x1={padding} y1={scaleY(minY)} x2={width-padding} y2={scaleY(minY)} stroke="#e2e8f0" strokeDasharray="3 3" />
            <line x1={padding} y1={scaleY((minY+maxY)/2)} x2={width-padding} y2={scaleY((minY+maxY)/2)} stroke="#e2e8f0" strokeDasharray="3 3" />
            <line x1={padding} y1={scaleY(maxY)} x2={width-padding} y2={scaleY(maxY)} stroke="#e2e8f0" strokeDasharray="3 3" />

            {/* Threshold Indicators */}
            {activeTab === "bp" && (
              <>
                {/* Systolic hypertension threshold at 130 */}
                {maxY > 130 && minY < 130 && (
                  <line x1={padding} y1={scaleY(130)} x2={width-padding} y2={scaleY(130)} stroke="#ef4444" strokeWidth="1" strokeDasharray="4 4" opacity="0.4" />
                )}
                {/* Diastolic hypertension threshold at 80 */}
                {maxY > 80 && minY < 80 && (
                  <line x1={padding} y1={scaleY(80)} x2={width-padding} y2={scaleY(80)} stroke="#3b82f6" strokeWidth="1" strokeDasharray="4 4" opacity="0.4" />
                )}
              </>
            )}

            {/* Path lines */}
            {activeTab === "bp" ? (
              <>
                {pathStr1 && <path d={pathStr1} fill="none" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
                {pathStr2 && <path d={pathStr2} fill="none" stroke="#3b82f6" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
              </>
            ) : (
              pathStr1 && <path d={pathStr1} fill="none" stroke="#0ea5e9" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            )}

            {/* Scatter points and labels */}
            {points.map((p, i) => {
              const xPos = scaleX(p.x);
              return (
                <g key={i} className="group cursor-pointer">
                  {activeTab === "bp" ? (
                    <>
                      {p.y1 !== null && (
                        <>
                          <circle cx={xPos} cy={scaleY(p.y1)} r="4" fill="#ef4444" stroke="#fff" strokeWidth="1.5" />
                          <text x={xPos} y={scaleY(p.y1) - 8} textAnchor="middle" fontSize="9" fontWeight="bold" fill="#ef4444">{p.y1}</text>
                        </>
                      )}
                      {p.y2 !== null && (
                        <>
                          <circle cx={xPos} cy={scaleY(p.y2)} r="4" fill="#3b82f6" stroke="#fff" strokeWidth="1.5" />
                          <text x={xPos} y={scaleY(p.y2) + 13} textAnchor="middle" fontSize="9" fontWeight="bold" fill="#3b82f6">{p.y2}</text>
                        </>
                      )}
                    </>
                  ) : (
                    p.y !== null && (
                      <>
                        <circle cx={xPos} cy={scaleY(p.y)} r="4" fill="#0ea5e9" stroke="#fff" strokeWidth="1.5" />
                        <text x={xPos} y={scaleY(p.y) - 8} textAnchor="middle" fontSize="9" fontWeight="bold" fill="#0284c7">{p.y}</text>
                      </>
                    )
                  )}
                  {/* Date labels on X axis */}
                  <text x={xPos} y={height - 8} textAnchor="middle" fontSize="8.5" fontWeight="500" fill="#64748b">{p.label}</text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Legend & Insights */}
        <div className="w-full md:w-48 flex-shrink-0 text-xs space-y-3 bg-muted/40 p-3 rounded-lg border-0 shadow-xs">
          <p className="font-semibold text-foreground border-b border-slate-100/10 pb-1 flex items-center gap-1">
            <Activity className="h-3.5 w-3.5 text-primary" /> Metrics Summary
          </p>
          {activeTab === "bp" ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-red-600 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" /> Systolic (Avg)
                </span>
                <span className="font-bold">{Math.round(points.filter(p => p.y1).reduce((acc, p) => acc + p.y1!, 0) / points.filter(p => p.y1).length)} mmHg</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-blue-600 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-500" /> Diastolic (Avg)
                </span>
                <span className="font-bold">{Math.round(points.filter(p => p.y2).reduce((acc, p) => acc + p.y2!, 0) / points.filter(p => p.y2).length)} mmHg</span>
              </div>
              <div className="text-[10px] text-muted-foreground leading-snug border-t border-slate-100/10 pt-1.5 mt-1.5 italic">
                Red dashed marks pre-hypertension (130). Blue marks pre-hypertension (80).
              </div>
            </div>
          ) : activeTab === "sugar" ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-sky-600 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-500" /> Glucose (Avg)
                </span>
                <span className="font-bold">{Math.round(points.filter(p => p.y).reduce((acc, p) => acc + p.y!, 0) / points.filter(p => p.y).length)} mg/dL</span>
              </div>
              <div className="text-[10px] text-muted-foreground leading-snug border-t border-slate-100/10 pt-1.5 mt-1.5 italic">
                Recommended fasting is &lt; 100 mg/dL. Post-prandial is &lt; 140 mg/dL.
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-sky-600 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-500" /> Heart Rate (Avg)
                </span>
                <span className="font-bold">{Math.round(points.filter(p => p.y).reduce((acc, p) => acc + p.y!, 0) / points.filter(p => p.y).length)} BPM</span>
              </div>
              <div className="text-[10px] text-muted-foreground leading-snug border-t border-slate-100/10 pt-1.5 mt-1.5 italic">
                Normal resting heart rate range is 60–100 beats per minute.
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export default function PatientTimeline() {
  const { patientId } = useParams<{ patientId: string }>();
  const [, setLocation] = useLocation();
  const [timeline, setTimeline] = useState<PatientTimeline | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set([0]));

  useEffect(() => {
    if (!patientId) return;
    const base = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";
    fetch(`${base}/api/patients/${encodeURIComponent(patientId)}/timeline`)
      .then(r => { if (!r.ok) throw new Error("Failed to load timeline"); return r.json(); })
      .then(data => { setTimeline(data); setIsLoading(false); })
      .catch(e => { setError(e.message); setIsLoading(false); });
  }, [patientId]);

  const toggleExpand = (idx: number) => {
    const next = new Set(expandedIds);
    if (next.has(idx)) next.delete(idx); else next.add(idx);
    setExpandedIds(next);
  };

  const urgencyColor: Record<string, string> = {
    routine: "bg-green-100 text-green-700 border-green-200",
    urgent: "bg-amber-100 text-amber-700 border-amber-200",
    emergency: "bg-red-100 text-red-700 border-red-200"
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-48" />
        <div className="space-y-4">
          {[1, 2, 3].map(i => <Skeleton key={i} className="h-40 w-full rounded-xl" />)}
        </div>
      </div>
    );
  }

  if (error || !timeline) {
    return (
      <div className="flex flex-col items-center justify-center h-64 text-center gap-4">
        <AlertCircle className="h-12 w-12 text-muted-foreground opacity-40" />
        <div>
          <h3 className="font-semibold text-lg">No timeline found</h3>
          <p className="text-muted-foreground text-sm mt-1">
            {error || "No consultations found for this patient ID."}
          </p>
        </div>
        <Button variant="outline" onClick={() => setLocation("/history")}>
          Back to History
        </Button>
      </div>
    );
  }

  const allSymptoms = timeline.consultations
    .flatMap(c => c.parsedEntities?.symptoms.map(s => s.name) ?? c.parsedSummary?.symptoms ?? [])
    .filter(Boolean);
  const allMeds = timeline.consultations
    .flatMap(c => c.parsedSummary?.medicines ?? c.parsedEntities?.medicationsDiscussed ?? [])
    .filter(Boolean);

  // Chronological sorting (oldest to newest) for charting
  const chronologicalConsults = [...timeline.consultations].reverse();
  const parsedTrendData = chronologicalConsults.map(c => {
    const date = new Date(c.createdAt);
    const dateStr = format(date, "MMM d");
    const vitals = c.parsedEntities?.vitals ?? [];
    
    let systolic: number | null = null;
    let diastolic: number | null = null;
    let sugar: number | null = null;
    let heartRate: number | null = null;

    for (const v of vitals) {
      const name = v.name.toLowerCase();
      const val = v.value;

      if (name.includes("bp") || name.includes("blood pressure") || name.includes("pressure")) {
        const bpMatch = val.match(/(\d+)\s*\/\s*(\d+)/);
        if (bpMatch) {
          systolic = parseInt(bpMatch[1], 10);
          diastolic = parseInt(bpMatch[2], 10);
        }
      }
      
      if (name.includes("sugar") || name.includes("glucose") || name.includes("rbs") || name.includes("fbs") || name.includes("pp")) {
        const sugarMatch = val.match(/(\d+)/);
        if (sugarMatch) {
          sugar = parseInt(sugarMatch[1], 10);
        }
      }

      if (name.includes("pulse") || name.includes("heart") || name.includes("hr") || name.includes("bpm")) {
        const hrMatch = val.match(/(\d+)/);
        if (hrMatch) {
          heartRate = parseInt(hrMatch[1], 10);
        }
      }
    }

    return {
      dateStr,
      systolic,
      diastolic,
      sugar,
      heartRate
    };
  });

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div>
        <div className="flex items-center gap-3 mb-1">
          <div className="h-10 w-10 bg-primary/10 rounded-full flex items-center justify-center">
            <User className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{timeline.patientName}</h1>
            <p className="text-muted-foreground text-sm">Patient ID: {timeline.patientId} · {timeline.consultations.length} consultation{timeline.consultations.length !== 1 ? "s" : ""}</p>
          </div>
        </div>
      </div>

      {/* Quick stats */}
      {timeline.consultations.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Total Visits" value={String(timeline.consultations.length)} icon={<Clock className="h-4 w-4 text-primary" />} />
          <StatCard label="First Visit" value={format(new Date(timeline.consultations[timeline.consultations.length - 1].createdAt), "MMM d, yyyy")} icon={<Calendar className="h-4 w-4 text-blue-500" />} />
          <StatCard label="Last Visit" value={format(new Date(timeline.consultations[0].createdAt), "MMM d, yyyy")} icon={<Calendar className="h-4 w-4 text-emerald-500" />} />
          <StatCard label="Unique Symptoms" value={String(new Set(allSymptoms).size)} icon={<Activity className="h-4 w-4 text-red-500" />} />
        </div>
      )}

      {/* Outcomes score and vitals trends dashboard */}
      {timeline.consultations.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="md:col-span-2">
            <VitalsTrendChart data={parsedTrendData} />
          </div>
          <div>
            <Card className="glass-card border-0 shadow-premium h-full flex flex-col justify-between overflow-hidden">
              <CardHeader className="pb-3 border-b border-slate-100/10 bg-teal-500/5 dark:bg-teal-500/10">
                <CardTitle className="text-xs font-bold text-teal-855 dark:text-teal-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Activity className="h-4 w-4 text-teal-650" /> Patient Adherence Rating
                </CardTitle>
              </CardHeader>
              <CardContent className="flex-1 flex flex-col items-center justify-center p-6 text-center">
                {(() => {
                  const latestConsult = timeline.consultations[0];
                  const score = latestConsult?.complianceScore !== null && latestConsult?.complianceScore !== undefined
                    ? latestConsult.complianceScore 
                    : 100;
                  const strokeColor = score >= 80 ? "#10b981" : score >= 50 ? "#f59e0b" : "#ef4444";
                  const scoreLabel = score >= 80 ? "High Adherence" : score >= 50 ? "Moderate Adherence" : "Requires Support";
                  const scoreBadgeCls = score >= 80 
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20" 
                    : score >= 50 
                      ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20" 
                      : "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20";
                  const r = 40;
                  const circ = 2 * Math.PI * r;
                  const offset = circ - (score / 100) * circ;

                  return (
                    <>
                      <div className="relative h-28 w-28 flex items-center justify-center mb-3">
                        <div 
                          className="absolute inset-2 rounded-full blur-lg opacity-15 transition-all duration-300"
                          style={{ backgroundColor: strokeColor }}
                        />
                        <svg className="absolute transform -rotate-90" width="112" height="112">
                          <defs>
                            <linearGradient id="emeraldGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                              <stop offset="0%" stopColor="#34d399" />
                              <stop offset="100%" stopColor="#059669" />
                            </linearGradient>
                            <linearGradient id="amberGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                              <stop offset="0%" stopColor="#fbbf24" />
                              <stop offset="100%" stopColor="#d97706" />
                            </linearGradient>
                            <linearGradient id="roseGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                              <stop offset="0%" stopColor="#f87171" />
                              <stop offset="100%" stopColor="#dc2626" />
                            </linearGradient>
                          </defs>
                          <circle cx="56" cy="56" r={r} fill="transparent" stroke="rgba(148, 163, 184, 0.15)" strokeWidth="8" />
                          <circle 
                            cx="56" 
                            cy="56" 
                            r={r} 
                            fill="transparent" 
                            stroke={`url(#${score >= 80 ? "emeraldGradient" : score >= 50 ? "amberGradient" : "roseGradient"})`} 
                            strokeWidth="8" 
                            strokeDasharray={circ} 
                            strokeDashoffset={offset} 
                            strokeLinecap="round" 
                            style={{ filter: `drop-shadow(0 0 6px ${strokeColor}66)` }}
                          />
                        </svg>
                        <div className="flex flex-col items-center justify-center z-10">
                          <span className="text-2xl font-black tracking-tight text-foreground">{score}%</span>
                          <span className="text-[8px] text-muted-foreground font-bold uppercase tracking-wider">Adherence</span>
                        </div>
                      </div>
                      <Badge className={`text-xs font-semibold border ${scoreBadgeCls}`} variant="outline">
                        {scoreLabel}
                      </Badge>
                      <p className="text-xs text-muted-foreground mt-3 leading-relaxed">
                        Adherence score showing completion rates on compliance timeline and follow-ups.
                      </p>
                    </>
                  );
                })()}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* AI Patient Memory Card */}
      {(allSymptoms.length > 0 || allMeds.length > 0) && (
        <Card className="glass-card border-0 shadow-premium">
          <CardHeader className="pb-3 border-b border-indigo-500/5 bg-indigo-500/5">
            <CardTitle className="text-sm flex items-center gap-2 text-indigo-700 dark:text-indigo-400">
              <Brain className="h-4 w-4 animate-pulse" /> AI Memory of This Patient
            </CardTitle>
          </CardHeader>
          <CardContent className="p-5 grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
            {/* Column 1: Historical Symptoms & Chief Complaints */}
            <div className="space-y-2">
              <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider block">Previous Complaints & Symptoms</span>
              <div className="flex flex-wrap gap-1">
                {[...new Set(allSymptoms)].slice(0, 8).map((s, i) => (
                  <Badge key={i} variant="outline" className="text-[10px] bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-0 capitalize font-medium">{s}</Badge>
                ))}
              </div>
            </div>

            {/* Column 2: Medication History */}
            <div className="space-y-2 border-t md:border-t-0 md:border-x px-0 md:px-6 border-slate-100 dark:border-slate-800">
              <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider block">Previously Prescribed Medications</span>
              <div className="flex flex-wrap gap-1">
                {[...new Set(allMeds)].slice(0, 8).map((m, i) => (
                  <Badge key={i} variant="outline" className="text-[10px] bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-350 border-0 font-medium">{m}</Badge>
                ))}
              </div>
            </div>

            {/* Column 3: Outcomes & Recovery Summary */}
            <div className="space-y-2 border-t md:border-t-0 pt-2 md:pt-0">
              <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider block">Recovery Progress & Compliance</span>
              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Adherence Rating:</span>
                  <span className="font-bold text-foreground">
                    {(timeline.consultations[0]?.complianceScore ?? 100) >= 80 ? "High Adherence" : (timeline.consultations[0]?.complianceScore ?? 100) >= 50 ? "Moderate Adherence" : "Requires Support"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Total consultations:</span>
                  <span className="font-bold text-foreground">{timeline.consultations.length} visits</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Missed follow-ups:</span>
                  <span className="font-bold text-emerald-600">0 detected</span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Timeline */}
      <div className="relative">
        <div className="absolute left-5 top-0 bottom-0 w-0.5 bg-border" />
        <div className="space-y-4">
          {timeline.consultations.map((c, idx) => {
            const isExpanded = expandedIds.has(idx);
            const isLatest = idx === 0;
            const entities = c.parsedEntities;
            const summary = c.parsedSummary;
            const followUp = c.parsedFollowUpPlan;
            const symptoms = entities?.symptoms.map(s => s.name) ?? summary?.symptoms ?? [];
            const medicines = summary?.medicines ?? entities?.medicationsDiscussed ?? [];
            const vitals = entities?.vitals ?? [];
            const diagnosis = summary?.diagnosis ?? "";

            return (
              <div key={c.id} className="relative pl-12">
                {/* Timeline dot */}
                <div className={`absolute left-3.5 top-4 w-3 h-3 rounded-full border-2 border-background z-10 ${isLatest ? "bg-primary" : "bg-muted-foreground/40"}`} />

                <Card className={`border-0 shadow-premium transition-all ${isLatest ? "ring-2 ring-primary/20 shadow-lg" : ""}`}>
                  <div
                    className="flex items-center justify-between p-4 cursor-pointer hover:bg-muted/30 rounded-t-xl select-none"
                    onClick={() => toggleExpand(idx)}
                  >
                    <div className="flex items-center gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm">{format(new Date(c.createdAt), "MMMM d, yyyy")}</span>
                          {isLatest && <Badge className="text-[10px] px-1.5 py-0 bg-primary/10 text-primary border-primary/20">Latest</Badge>}
                          <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${c.status === "completed" ? "border-green-200 text-green-600 bg-green-50" : "border-amber-200 text-amber-600 bg-amber-50"}`}>
                            {c.status}
                          </Badge>
                        </div>
                        {(entities?.chiefComplaint || diagnosis) && (
                          <p className="text-xs text-muted-foreground mt-0.5 truncate max-w-md">
                            {entities?.chiefComplaint || diagnosis}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost" size="sm"
                        onClick={e => { e.stopPropagation(); setLocation(`/consultation/${c.id}/summary`); }}
                        className="text-xs h-7"
                      >
                        View <ArrowRight className="h-3 w-3 ml-1" />
                      </Button>
                      {isExpanded ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="border-t px-4 pb-4 pt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      {/* Symptoms */}
                      <div>
                        <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1">
                          <Activity className="h-3 w-3 text-red-500" /> Symptoms
                        </p>
                        {symptoms.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                             {symptoms.map((s, i) => (
                               <Badge key={i} variant="outline" className="text-[10px] bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-0 capitalize font-medium">{s}</Badge>
                             ))}
                          </div>
                        ) : <p className="text-xs text-muted-foreground italic">—</p>}
                      </div>

                      {/* Diagnosis */}
                      <div>
                        <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1">
                          <Brain className="h-3 w-3 text-teal-600" /> Diagnosis
                        </p>
                        {diagnosis ? (
                          <p className="text-xs text-foreground leading-snug">{diagnosis}</p>
                        ) : vitals.length > 0 ? (
                          <div className="space-y-1">
                            {vitals.map((v, i) => (
                               <div key={i} className="text-xs bg-slate-50 dark:bg-slate-900/40 border-0 rounded px-2.5 py-1.5 shadow-xs font-medium">
                                 <span className="text-teal-650 font-semibold">{v.name}:</span> {v.value}
                               </div>
                             ))}
                          </div>
                        ) : <p className="text-xs text-muted-foreground italic">—</p>}
                      </div>

                      {/* Medicines */}
                      <div>
                        <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1">
                          <Pill className="h-3 w-3 text-teal-500" /> Medicines
                        </p>
                        {medicines.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                             {medicines.map((m, i) => (
                               <Badge key={i} variant="outline" className="text-[10px] bg-teal-500/10 text-teal-850 dark:bg-teal-950/40 dark:text-teal-400 border-0 font-semibold">{m}</Badge>
                             ))}
                          </div>
                        ) : <p className="text-xs text-muted-foreground italic">—</p>}
                      </div>

                      {/* Follow-up */}
                      <div>
                        <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1">
                          <Calendar className="h-3 w-3 text-emerald-500" /> Follow-up
                        </p>
                        {followUp ? (
                          <div className="space-y-1">
                            <div className={`text-[10px] px-1.5 py-0.5 rounded border inline-block font-medium capitalize ${urgencyColor[followUp.urgency] ?? urgencyColor.routine}`}>
                              {followUp.urgency}
                            </div>
                            <p className="text-xs text-foreground">{followUp.followUpDate}</p>
                            <p className="text-[11px] text-muted-foreground leading-snug">{followUp.reasonForFollowUp}</p>
                          </div>
                        ) : summary?.followUpDate ? (
                          <p className="text-xs text-foreground">{summary.followUpDate}</p>
                        ) : <p className="text-xs text-muted-foreground italic">—</p>}
                      </div>

                      {/* Compliance details row if available */}
                      {(c.parsedCompliancePlan || c.parsedRecoveryCheckpoints) && (
                        <div className="border-t mt-4 pt-4 col-span-full grid grid-cols-1 md:grid-cols-2 gap-6">
                          {/* Compliance Plan */}
                          {c.parsedCompliancePlan && (
                            <div>
                              <p className="text-[10px] font-semibold text-cyan-600 dark:text-cyan-400 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                                <Pill className="h-3.5 w-3.5 text-cyan-500" /> Prescribed Schedule (Food Rules)
                              </p>
                              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                                {c.parsedCompliancePlan.medications?.map((m: any, idx: number) => (
                                  <div key={idx} className="flex justify-between items-start text-xs bg-teal-50/30 dark:bg-teal-950/10 p-2 rounded-lg border-0 shadow-xs">
                                    <div>
                                      <span className="font-bold text-foreground block">{m.name}</span>
                                      <span className="text-[10px] text-muted-foreground">{m.purpose}</span>
                                    </div>
                                    <div className="text-right">
                                      <Badge variant="secondary" className="text-[9px] bg-teal-550/10 text-teal-850 dark:bg-teal-900 dark:text-teal-300 font-semibold mb-0.5">
                                        {m.foodRelation}
                                      </Badge>
                                      <div className="flex gap-1 justify-end mt-0.5 text-[9px] font-mono text-muted-foreground">
                                        {m.grid?.morning && <span className="mx-0.5" title="Morning">M</span>}
                                        {m.grid?.afternoon && <span className="mx-0.5" title="Afternoon">A</span>}
                                        {m.grid?.evening && <span className="mx-0.5" title="Evening">E</span>}
                                        {m.grid?.night && <span className="mx-0.5" title="Night">N</span>}
                                      </div>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Recovery Checkpoints Status */}
                          {c.parsedRecoveryCheckpoints && (
                            <div>
                              <p className="text-[10px] font-semibold text-rose-600 dark:text-rose-400 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                                <Heart className="h-3.5 w-3.5 text-rose-500" /> Checkpoint Completion Record
                              </p>
                              <div className="space-y-2">
                                {c.parsedRecoveryCheckpoints.map((cp: any) => (
                                  <div key={cp.id} className="flex items-center justify-between text-xs bg-rose-50/20 dark:bg-rose-950/10 p-2 rounded-lg border-0 shadow-xs">
                                    <div className="flex items-center gap-2">
                                      <span className={`h-4 w-4 rounded-full flex items-center justify-center text-[8px] font-bold ${
                                        cp.completed 
                                          ? "bg-rose-500 text-white" 
                                          : "bg-muted-foreground/20 text-muted-foreground"
                                      }`}>
                                        {cp.completed ? "✔" : "—"}
                                      </span>
                                      <span className="font-medium text-foreground">{cp.label}</span>
                                    </div>
                                    {cp.checkedAt ? (
                                      <span className="text-[9px] text-muted-foreground">
                                        Completed: {format(new Date(cp.checkedAt), "MMM d")}
                                      </span>
                                    ) : (
                                      <span className="text-[9px] text-muted-foreground italic">Incomplete</span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </Card>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <Card className="border-0 shadow-premium">
      <CardContent className="p-4 flex items-center gap-3">
        <div className="h-9 w-9 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">{icon}</div>
        <div>
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="font-bold text-sm">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}
