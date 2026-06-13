import React from "react";
import { Link } from "wouter";
import { useGetConsultationStats, useListConsultations } from "@workspace/api-client-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Users, Activity, CheckCircle, Calendar, Plus, FileText, Mic } from "lucide-react";
import { format } from "date-fns";

export default function Home() {
  const { data: stats, isLoading: statsLoading } = useGetConsultationStats();
  const { data: consultations, isLoading: consultationsLoading } = useListConsultations();

  const consultationList: any[] = Array.isArray(consultations)
    ? consultations
    : Array.isArray((consultations as any)?.consultations)
      ? (consultations as any).consultations
      : [];

  const recentConsultations = consultationList.slice(0, 5);

  return (
    <div className="space-y-8 pb-8">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-slate-900 dark:text-slate-50" data-testid="text-page-title">
            Workspace Dashboard
          </h1>
          <p className="text-muted-foreground mt-1 text-sm font-medium">Overview of today's clinical intelligence sessions.</p>
        </div>
        <Button asChild size="lg" className="shadow-premium bg-teal-600 hover:bg-teal-700 text-white border-0 transition-all duration-200" data-testid="button-new-consultation">
          <Link href="/consultation/new">
            <Plus className="mr-2 h-5 w-5" /> Start Consultation
          </Link>
        </Button>
      </div>

      {statsLoading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map(i => (
            <Card key={i} className="glass-card border-0 shadow-premium animate-pulse">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-4 rounded-full" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-8 w-16 mb-1" />
                <Skeleton className="h-3 w-32" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : stats ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Card className="glass-card border-0 shadow-premium hover:shadow-md hover:scale-[1.01] transition-all duration-200 relative overflow-hidden group">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Today's Sessions</CardTitle>
              <Calendar className="h-4 w-4 text-teal-650 dark:text-teal-400 group-hover:scale-105 transition-transform duration-200" />
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-black text-foreground tracking-tight" data-testid="text-stats-today">{stats.todayCount}</div>
              <p className="text-[10px] font-semibold text-muted-foreground mt-1 uppercase tracking-wider">Consultations today</p>
            </CardContent>
          </Card>

          <Card className="glass-card border-0 shadow-premium hover:shadow-md hover:scale-[1.01] transition-all duration-200 relative overflow-hidden group">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Active</CardTitle>
              <Activity className="h-4 w-4 text-teal-650 dark:text-teal-400 animate-pulse" />
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-black text-teal-850 dark:text-teal-400 tracking-tight animate-pulse" data-testid="text-stats-active">{stats.active}</div>
              <p className="text-[10px] font-semibold text-muted-foreground mt-1 uppercase tracking-wider">Currently in progress</p>
            </CardContent>
          </Card>

          <Card className="glass-card border-0 shadow-premium hover:shadow-md hover:scale-[1.01] transition-all duration-200 relative overflow-hidden group">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Completed</CardTitle>
              <CheckCircle className="h-4 w-4 text-teal-650 dark:text-teal-400 group-hover:scale-105 transition-transform duration-200" />
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-black text-foreground tracking-tight" data-testid="text-stats-completed">{stats.completed}</div>
              <p className="text-[10px] font-semibold text-muted-foreground mt-1 uppercase tracking-wider">Successfully concluded</p>
            </CardContent>
          </Card>

          <Card className="glass-card border-0 shadow-premium hover:shadow-md hover:scale-[1.01] transition-all duration-200 relative overflow-hidden group">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Total Patients</CardTitle>
              <Users className="h-4 w-4 text-teal-650 dark:text-teal-400 group-hover:scale-105 transition-transform duration-200" />
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-black text-foreground tracking-tight" data-testid="text-stats-total">{stats.total}</div>
              <p className="text-[10px] font-semibold text-muted-foreground mt-1 uppercase tracking-wider">All time database</p>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <div className="flex flex-col space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold tracking-tight text-slate-800 dark:text-slate-100">Recent Consultations</h2>
          <Button variant="ghost" asChild size="sm" className="text-teal-850 dark:text-teal-400 hover:text-teal-900 font-semibold text-xs uppercase tracking-wider">
            <Link href="/history" data-testid="link-view-all">View all</Link>
          </Button>
        </div>

        <Card className="glass-card border-0 shadow-premium overflow-hidden rounded-xl">
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t-0">
            {consultationsLoading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="p-6 flex items-center gap-4">
                  <Skeleton className="h-10 w-10 rounded-full" />
                  <div className="space-y-2 flex-1">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                  <Skeleton className="h-8 w-20" />
                </div>
              ))
            ) : recentConsultations.length > 0 ? (
              recentConsultations.map((consultation) => {
                const initials = consultation.patientName.charAt(0).toUpperCase();
                
                return (
                  <div key={consultation.id} className="p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-teal-500/5 dark:hover:bg-teal-950/5 transition-all duration-200" data-testid={`row-consultation-${consultation.id}`}>
                    <div className="flex items-center gap-4">
                      <div className="h-10 w-10 rounded-full bg-gradient-to-tr from-teal-700 to-teal-500 text-white flex items-center justify-center font-extrabold shadow-sm text-sm">
                        {initials}
                      </div>
                      <div>
                        <h3 className="font-semibold text-foreground text-sm sm:text-base">{consultation.patientName}</h3>
                        <div className="flex flex-wrap items-center text-xs text-muted-foreground mt-1 gap-2">
                          <span className="font-medium">{format(new Date(consultation.createdAt), "MMM d, yyyy 'at' h:mm a")}</span>
                          {consultation.patientId && (
                            <>
                              <span>•</span>
                              <span className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-[10px]">ID: {consultation.patientId}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge 
                        variant="outline"
                        className={`text-xs font-semibold px-2 py-0.5 border-0 ${
                          consultation.status === "active" 
                            ? "bg-teal-500/10 text-teal-800 dark:text-teal-400 animate-pulse" 
                            : consultation.status === "completed" 
                              ? "bg-emerald-500/10 text-emerald-750 dark:text-emerald-400" 
                              : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-350"
                        }`}
                      >
                        {consultation.status}
                      </Badge>
                      {consultation.status === "active" ? (
                        <Button asChild size="sm" className="shadow-sm bg-teal-600 hover:bg-teal-700 text-white font-medium border-0 transition-all duration-200" data-testid={`link-record-${consultation.id}`}>
                          <Link href={`/consultation/${consultation.id}/record`}>
                            <Mic className="w-3.5 h-3.5 mr-1.5" /> Resume
                          </Link>
                        </Button>
                      ) : (
                        <Button variant="outline" asChild size="sm" className="shadow-sm hover:bg-slate-100 dark:hover:bg-slate-800 border-slate-100 dark:border-slate-800 transition-all duration-200" data-testid={`link-summary-${consultation.id}`}>
                          <Link href={`/consultation/${consultation.id}/summary`}>
                            <FileText className="w-3.5 h-3.5 mr-1.5" /> Summary
                          </Link>
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="flex flex-col items-center justify-center p-12 text-center" data-testid="empty-recent-consultations">
                <div className="w-16 h-16 bg-muted rounded-full flex items-center justify-center mb-4 text-muted-foreground">
                  <Users className="w-8 h-8" />
                </div>
                <h3 className="text-lg font-medium text-foreground">No consultations yet</h3>
                <p className="text-muted-foreground mt-2 max-w-sm text-sm">
                  Start your first consultation to begin recording and generating medical summaries.
                </p>
                <Button asChild className="mt-6 shadow-premium bg-teal-600 hover:bg-teal-700 text-white border-0">
                  <Link href="/consultation/new">Start Consultation</Link>
                </Button>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
