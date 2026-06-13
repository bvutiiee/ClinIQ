import React, { useState, useMemo } from "react";
import { Link } from "wouter";
import { useListConsultations } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Search, Filter, Calendar, User, Activity, FileText, ChevronRight } from "lucide-react";
import { format } from "date-fns";

export default function History() {
  const { data: consultations, isLoading } = useListConsultations();
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const filteredConsultations = useMemo(() => {
    if (!consultations) return [];
    
    return consultations.filter(c => {
      const matchesSearch = c.patientName.toLowerCase().includes(searchQuery.toLowerCase()) || 
                           (c.patientId && c.patientId.toLowerCase().includes(searchQuery.toLowerCase()));
      
      const matchesStatus = statusFilter === "all" || c.status === statusFilter;
      
      return matchesSearch && matchesStatus;
    }).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [consultations, searchQuery, statusFilter]);

  return (
    <div className="space-y-6 h-full flex flex-col pb-8">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-slate-900 dark:text-white" data-testid="text-page-title">
            Consultation Logbook
          </h1>
          <p className="text-muted-foreground mt-1 text-sm font-medium">Index of all recorded clinical sessions and compliance reports.</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-4 items-center">
        <div className="relative flex-1 w-full">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-teal-600 dark:text-teal-400" />
          <Input
            placeholder="Search by patient name or ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10 h-11 border-slate-200/80 focus:border-teal-500/60 focus:ring-teal-500/10 rounded-xl text-sm"
            data-testid="input-search-history"
          />
        </div>
        <div className="flex items-center gap-2 flex-shrink-0 w-full sm:w-auto">
          <div className="bg-slate-900/5 dark:bg-slate-900/40 border border-slate-200/50 dark:border-slate-800 rounded-xl p-1 flex w-full">
            <button 
              className={`flex-1 sm:flex-none px-4 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-all ${statusFilter === 'all' ? 'bg-white dark:bg-slate-850 text-teal-700 dark:text-teal-400 shadow-sm border border-slate-100 dark:border-slate-800' : 'text-slate-500 hover:text-foreground'}`}
              onClick={() => setStatusFilter('all')}
              data-testid="filter-all"
            >
              All
            </button>
            <button 
              className={`flex-1 sm:flex-none px-4 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-all ${statusFilter === 'completed' ? 'bg-white dark:bg-slate-850 text-emerald-700 dark:text-emerald-400 shadow-sm border border-slate-100 dark:border-slate-800' : 'text-slate-500 hover:text-foreground'}`}
              onClick={() => setStatusFilter('completed')}
              data-testid="filter-completed"
            >
              Completed
            </button>
            <button 
              className={`flex-1 sm:flex-none px-4 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-all ${statusFilter === 'active' ? 'bg-white dark:bg-slate-850 text-teal-600 dark:text-teal-400 shadow-sm border border-slate-100 dark:border-slate-800' : 'text-slate-500 hover:text-foreground'}`}
              onClick={() => setStatusFilter('active')}
              data-testid="filter-active"
            >
              Active
            </button>
          </div>
        </div>
      </div>

      <Card className="flex-1 overflow-hidden flex flex-col bg-white dark:bg-slate-900 border-0 shadow-premium rounded-2xl">
        <div className="flex-1 overflow-auto">
          {isLoading ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="p-5 flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <Skeleton className="h-10 w-10 rounded-full" />
                    <div className="space-y-2">
                      <Skeleton className="h-4 w-40" />
                      <Skeleton className="h-3 w-32" />
                    </div>
                  </div>
                  <Skeleton className="h-8 w-24 hidden sm:block" />
                </div>
              ))}
            </div>
          ) : filteredConsultations.length > 0 ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredConsultations.map((consultation) => {
                const initials = consultation.patientName.charAt(0).toUpperCase();
                const bgGradient = "from-teal-700 to-teal-500";

                return (
                  <Link 
                    key={consultation.id} 
                    href={consultation.status === 'active' ? `/consultation/${consultation.id}/record` : `/consultation/${consultation.id}/summary`}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-teal-500/5 dark:hover:bg-teal-950/5 transition-all duration-200 block group"
                    data-testid={`history-row-${consultation.id}`}
                  >
                    <div className="flex items-center gap-4">
                      <div className={`h-11 w-11 rounded-full bg-gradient-to-br ${bgGradient} text-white flex items-center justify-center font-extrabold shadow-sm text-sm`}>
                        {initials}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold text-foreground text-sm sm:text-base group-hover:text-teal-700 transition-colors">
                            {consultation.patientName}
                          </h3>
                          <Badge 
                            variant="outline" 
                            className={`text-[9px] font-bold px-2 py-0 border uppercase tracking-wider ${
                              consultation.status === "active" 
                                ? "bg-teal-500/10 text-teal-700 dark:text-teal-400 border-teal-500/20 animate-pulse" 
                                : consultation.status === "completed" 
                                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20" 
                                  : "bg-slate-500/10 text-slate-700 dark:text-slate-400 border-slate-500/20"
                            }`}
                          >
                            {consultation.status}
                          </Badge>
                        </div>
                        
                        <div className="flex flex-wrap items-center text-xs text-muted-foreground mt-1 gap-x-4 gap-y-1">
                          <span className="flex items-center gap-1 font-medium">
                            <Calendar className="h-3.5 w-3.5 text-teal-600" />
                            {format(new Date(consultation.createdAt), "MMM d, yyyy · h:mm a")}
                          </span>
                          {consultation.patientId && (
                            <span className="flex items-center gap-1 font-medium">
                              <User className="h-3.5 w-3.5 text-teal-500" />
                              <span className="font-mono bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded text-[10px]">ID: {consultation.patientId}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    
                    <div className="flex items-center self-end sm:self-auto text-teal-700 dark:text-teal-400 group-hover:translate-x-1 transition-transform">
                      <span className="text-xs font-bold uppercase tracking-wider mr-2 hidden group-hover:inline-block transition-all">
                        {consultation.status === 'active' ? 'Resume Scribe' : 'View Summary'}
                      </span>
                      <ChevronRight className="h-5 w-5" />
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center p-12 text-center h-full min-h-[400px]">
              <div className="w-16 h-16 bg-muted rounded-full flex items-center justify-center mb-4 text-muted-foreground">
                <Filter className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-bold text-foreground mb-2">No results found</h3>
              <p className="text-muted-foreground text-sm max-w-sm mb-6">
                We couldn't find any consultations matching your current search and filter criteria.
              </p>
              <Button 
                variant="outline" 
                onClick={() => {
                  setSearchQuery("");
                  setStatusFilter("all");
                }}
                className="rounded-xl border-slate-200"
              >
                Clear Filters
              </Button>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
