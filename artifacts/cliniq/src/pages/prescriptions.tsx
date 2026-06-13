import React, { useMemo } from "react";
import { useLocation } from "wouter";
import { useListConsultations } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { Pill, ArrowRight, PlusCircle, Calendar, Sparkles, FileCheck2, ClipboardList } from "lucide-react";

export default function Prescriptions() {
  const [, setLocation] = useLocation();
  const { data: consultations = [], isLoading } = useListConsultations();

  const withPrescription = consultations.filter(c => c.prescriptionDraft);
  const withoutPrescription = consultations.filter(c => !c.prescriptionDraft && c.status === "completed");

  const stats = useMemo(() => {
    return {
      total: consultations.length,
      drafts: withPrescription.length,
      pending: withoutPrescription.length,
    };
  }, [consultations, withPrescription, withoutPrescription]);

  if (isLoading) {
    return (
      <div className="space-y-6 pb-12">
        <div className="space-y-2">
          <Skeleton className="h-8 w-48 rounded-lg" />
          <Skeleton className="h-4 w-72 rounded-lg" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map(i => <Skeleton key={i} className="h-24 rounded-2xl" />)}
        </div>
        <div className="space-y-3">
          <Skeleton className="h-5 w-36 rounded-lg" />
          {[1, 2].map(i => <Skeleton key={i} className="h-20 w-full rounded-2xl" />)}
        </div>
      </div>
    );
  }

  // Helper for generating consistent patient initial gradients
  const getAvatarGradient = (name: string) => {
    return "from-teal-700 to-teal-500";
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
          <Pill className="h-7 w-7 text-teal-600" /> Prescriptions
        </h1>
        <p className="text-muted-foreground text-sm font-medium mt-1">
          Review, edit, and authorize AI-generated prescription drafts for patients.
        </p>
      </div>

      {/* Stats row */}
      {consultations.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border-0 shadow-premium flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Total Sessions</span>
              <p className="text-2xl font-black text-foreground">{stats.total}</p>
            </div>
            <div className="h-10 w-10 bg-teal-500/10 rounded-xl flex items-center justify-center text-teal-700 dark:text-teal-400">
              <ClipboardList className="h-5 w-5" />
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border-0 shadow-premium flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Drafts Ready</span>
              <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{stats.drafts}</p>
            </div>
            <div className="h-10 w-10 bg-emerald-500/10 rounded-xl flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <FileCheck2 className="h-5 w-5" />
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border-0 shadow-premium flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Needs Generation</span>
              <p className="text-2xl font-black text-amber-600 dark:text-amber-400">{stats.pending}</p>
            </div>
            <div className="h-10 w-10 bg-amber-500/10 rounded-xl flex items-center justify-center text-amber-600 dark:text-amber-400">
              <Sparkles className="h-5 w-5 text-amber-500" />
            </div>
          </div>
        </div>
      )}

      {/* With Prescription Section */}
      {withPrescription.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-widest pl-1">Prescription Drafts Ready</h2>
          <div className="grid gap-3">
            {withPrescription.map(c => {
              let parsedRx: { diagnosis?: string; medicines?: any[] } | null = null;
              try { parsedRx = JSON.parse(c.prescriptionDraft!); } catch { /* ignore */ }
              
              const initials = c.patientName.charAt(0).toUpperCase();
              const bgGradient = getAvatarGradient(c.patientName);
              const medCount = parsedRx?.medicines?.length || 0;

              return (
                <Card 
                  key={c.id} 
                  className="bg-white dark:bg-slate-900 border-0 hover:scale-[1.005] shadow-premium hover:shadow-md transition-all duration-300 cursor-pointer group rounded-xl overflow-hidden" 
                  onClick={() => setLocation(`/consultation/${c.id}/prescription`)}
                >
                  <CardContent className="p-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className={`h-11 w-11 rounded-full bg-gradient-to-br ${bgGradient} text-white flex items-center justify-center font-extrabold shadow-sm text-sm flex-shrink-0`}>
                        {initials}
                      </div>
                      <div>
                        <p className="font-semibold text-foreground text-sm sm:text-base group-hover:text-teal-700 transition-colors">
                          {c.patientName}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          {parsedRx?.diagnosis ? (
                            <p className="text-xs text-muted-foreground truncate max-w-xs font-medium">
                              {parsedRx.diagnosis}
                            </p>
                          ) : (
                            <p className="text-xs text-muted-foreground font-medium">AI generated draft</p>
                          )}
                          {medCount > 0 && (
                            <>
                              <span className="text-[10px] text-muted-foreground/60">•</span>
                              <Badge variant="outline" className="text-[9px] font-bold bg-teal-500/5 text-teal-700 border-teal-500/10 py-0 rounded-full">
                                {medCount} med{medCount !== 1 ? "s" : ""}
                              </Badge>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="hidden sm:flex items-center gap-1.5 text-xs text-muted-foreground font-medium">
                        <Calendar className="h-3.5 w-3.5 text-teal-600" />
                        <span>{format(new Date(c.createdAt), "MMM d, yyyy")}</span>
                      </div>
                      <Badge className="text-[10px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-900 rounded-full px-2.5 py-0.5">
                        Draft Saved
                      </Badge>
                      <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-teal-700 group-hover:translate-x-0.5 transition-all" />
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Without Prescription Section */}
      {withoutPrescription.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-widest pl-1">Generate Prescription</h2>
          <div className="grid gap-3">
            {withoutPrescription.map(c => {
              const initials = c.patientName.charAt(0).toUpperCase();
              const bgGradient = getAvatarGradient(c.patientName);

              return (
                <Card 
                  key={c.id} 
                  className="bg-white dark:bg-slate-900 border border-dashed border-teal-500/20 hover:border-teal-500/40 hover:bg-teal-500/[0.01] hover:scale-[1.005] transition-all duration-300 cursor-pointer group rounded-xl overflow-hidden" 
                  onClick={() => setLocation(`/consultation/${c.id}/prescription`)}
                >
                  <CardContent className="p-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className={`h-11 w-11 rounded-full bg-gradient-to-br ${bgGradient} text-white flex items-center justify-center font-extrabold shadow-sm text-sm flex-shrink-0 opacity-70`}>
                        {initials}
                      </div>
                      <div>
                        <p className="font-semibold text-foreground text-sm sm:text-base group-hover:text-teal-700 transition-colors">
                          {c.patientName}
                        </p>
                        <p className="text-xs text-muted-foreground font-medium mt-0.5">
                          Scribing completed. No prescription generated yet.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="hidden sm:flex items-center gap-1.5 text-xs text-muted-foreground font-medium">
                        <Calendar className="h-3.5 w-3.5 text-teal-600" />
                        <span>{format(new Date(c.createdAt), "MMM d, yyyy")}</span>
                      </div>
                      <Button 
                        size="sm" 
                        variant="ghost" 
                        className="text-xs font-bold bg-teal-500/10 text-teal-700 hover:bg-teal-500/20 hover:text-teal-800 rounded-xl px-3" 
                        onClick={e => { e.stopPropagation(); setLocation(`/consultation/${c.id}/prescription`); }}
                      >
                        <PlusCircle className="h-3.5 w-3.5 mr-1" /> Generate
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Empty State */}
      {withPrescription.length === 0 && withoutPrescription.length === 0 && (
        <Card className="border-dashed border border-slate-200 dark:border-slate-800 shadow-premium bg-white dark:bg-slate-900 rounded-2xl">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center gap-4">
            <div className="h-14 w-14 bg-teal-500/10 rounded-full flex items-center justify-center">
              <Pill className="h-7 w-7 text-teal-600" />
            </div>
            <div>
              <p className="font-bold text-lg text-foreground">No prescription drafts yet</p>
              <p className="text-muted-foreground text-sm max-w-sm mt-1">Complete a consultation to let the AI automatically generate a digital prescription draft.</p>
            </div>
            <Button onClick={() => setLocation("/consultation/new")} className="shadow-premium bg-teal-700 hover:bg-teal-800 border-0 text-white rounded-xl">
              New Consultation
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
