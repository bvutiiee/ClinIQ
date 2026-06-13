import React, { useMemo } from "react";
import { useLocation } from "wouter";
import { useListConsultations } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { Users, ArrowRight, Calendar, Clock } from "lucide-react";

export default function Patients() {
  const [, setLocation] = useLocation();
  const { data: consultations = [], isLoading } = useListConsultations();

  const patients = useMemo(() => {
    const map = new Map<string, { patientName: string; patientId: string; count: number; lastVisit: string; firstVisit: string }>();
    for (const c of consultations) {
      if (!c.patientId) continue;
      const existing = map.get(c.patientId);
      if (!existing) {
        map.set(c.patientId, { patientName: c.patientName, patientId: c.patientId, count: 1, lastVisit: c.createdAt, firstVisit: c.createdAt });
      } else {
        existing.count += 1;
        if (new Date(c.createdAt) > new Date(existing.lastVisit)) existing.lastVisit = c.createdAt;
        if (new Date(c.createdAt) < new Date(existing.firstVisit)) existing.firstVisit = c.createdAt;
      }
    }
    return Array.from(map.values()).sort((a, b) => new Date(b.lastVisit).getTime() - new Date(a.lastVisit).getTime());
  }, [consultations]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        {[1, 2, 3].map(i => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="text-3xl font-black tracking-tight text-slate-900 dark:text-slate-50 flex items-center gap-2.5">
          <Users className="h-7 w-7 text-teal-650" /> Patient Directory
        </h1>
        <p className="text-muted-foreground text-sm font-medium mt-1">
          Review visit logs, outcome score ratings, and longitudinal timelines.
        </p>
      </div>

      {patients.length === 0 ? (
        <Card className="border-dashed border border-slate-200 dark:border-slate-800 shadow-premium bg-white dark:bg-slate-900 rounded-2xl">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center gap-4">
            <div className="h-14 w-14 bg-teal-500/10 rounded-full flex items-center justify-center">
              <Users className="h-7 w-7 text-teal-600 animate-pulse" />
            </div>
            <div>
              <p className="font-bold text-lg text-foreground">No patient timelines yet</p>
              <p className="text-muted-foreground text-sm max-w-sm mt-1">Start your first AI-scribed consultation to generate longitudinal timelines.</p>
            </div>
            <Button onClick={() => setLocation("/consultation/new")} className="shadow-premium bg-teal-600 hover:bg-teal-700 border-0 text-white rounded-xl">
              New Consultation
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {patients.map(p => {
            const initials = p.patientName.charAt(0).toUpperCase();

            return (
              <Card 
                key={p.patientId} 
                className="glass-card border-0 shadow-premium hover:shadow-md hover:scale-[1.005] transition-all duration-200 cursor-pointer group rounded-xl overflow-hidden" 
                onClick={() => setLocation(`/patient/${p.patientId}/timeline`)}
              >
                <CardContent className="p-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="h-11 w-11 rounded-full bg-gradient-to-tr from-teal-700 to-teal-500 text-white flex items-center justify-center font-extrabold shadow-sm text-sm flex-shrink-0">
                      {initials}
                    </div>
                    <div>
                      <p className="font-semibold text-foreground text-sm sm:text-base group-hover:text-teal-850 transition-colors">{p.patientName}</p>
                      <p className="text-[11px] text-muted-foreground font-mono mt-0.5 bg-slate-100 dark:bg-slate-800/80 px-1.5 py-0.5 rounded w-fit">ID: {p.patientId}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-6">
                    <div className="hidden md:flex items-center gap-1.5 text-xs text-muted-foreground font-medium">
                      <Calendar className="h-3.5 w-3.5 text-teal-650" />
                      <span>Registered: {format(new Date(p.firstVisit), "MMM d, yyyy")}</span>
                    </div>
                    <div className="hidden sm:flex items-center gap-1.5 text-xs text-muted-foreground font-medium">
                      <Clock className="h-3.5 w-3.5 text-teal-650" />
                      <span>Last: {format(new Date(p.lastVisit), "MMM d, yyyy")}</span>
                    </div>
                    <Badge variant="secondary" className="text-xs bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-350 border-0 px-2.5 py-0.5 rounded-full font-bold">
                      {p.count} visit{p.count !== 1 ? "s" : ""}
                    </Badge>
                    <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-teal-850 group-hover:translate-x-0.5 transition-all" />
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
