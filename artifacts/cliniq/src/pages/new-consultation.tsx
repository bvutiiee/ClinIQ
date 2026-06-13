import React, { useState, useRef } from "react";
import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useCreateConsultation } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Badge } from "@/components/ui/badge";
import { Loader2, Plus, ArrowRight, UserCheck, AlertCircle, ChevronRight } from "lucide-react";

const formSchema = z.object({
  patientName: z.string().min(2, "Patient name must be at least 2 characters."),
  patientId: z.string().optional(),
});

type FormValues = z.infer<typeof formSchema>;

interface SimilarPatient {
  patientName: string;
  patientId: string | null;
  lastVisit: string;
  visitCount: number;
  score?: number;
}

const base = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";

function getApiErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (error && typeof error === "object") {
    const e = error as { error?: string; message?: string; data?: unknown };
    if (typeof e.error === "string" && e.error.trim()) return e.error;
    if (typeof e.message === "string" && e.message.trim()) return e.message;
    if (e.data && typeof e.data === "object") {
      const data = e.data as { error?: string; message?: string; detail?: string };
      if (typeof data.error === "string" && data.error.trim()) return data.error;
      if (typeof data.message === "string" && data.message.trim()) return data.message;
      if (typeof data.detail === "string" && data.detail.trim()) return data.detail;
    }
  }
  return "An unexpected error occurred";
}

export default function NewConsultation() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [similarPatients, setSimilarPatients] = useState<SimilarPatient[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedExisting, setSelectedExisting] = useState<SimilarPatient | null>(null);
  const searchTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const createConsultation = useCreateConsultation({
    mutation: {
      onSuccess: (data) => {
        toast({ title: "Consultation created", description: "Starting recording session..." });
        setLocation(`/consultation/${data.id}/record`);
      },
      onError: (error) => {
        toast({
          title: "Failed to create consultation",
          description: getApiErrorMessage(error),
          variant: "destructive",
        });
      }
    }
  });

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { patientName: "", patientId: "" },
  });

  async function searchSimilarPatients(name: string) {
    if (name.length < 2) { setSimilarPatients([]); return; }
    setIsSearching(true);
    try {
      const res = await fetch(`${base}/api/patients/search?name=${encodeURIComponent(name)}`);
      if (res.ok) {
        const data = await res.json() as { matches: SimilarPatient[] };
        setSimilarPatients(data.matches ?? []);
      }
    } catch { setSimilarPatients([]); }
    finally { setIsSearching(false); }
  }

  function onNameChange(value: string) {
    setSelectedExisting(null);
    if (searchTimeout.current) clearTimeout(searchTimeout.current);
    searchTimeout.current = setTimeout(() => searchSimilarPatients(value), 500);
  }

  function selectExistingPatient(patient: SimilarPatient) {
    setSelectedExisting(patient);
    form.setValue("patientName", patient.patientName);
    form.setValue("patientId", patient.patientId ?? "");
    setSimilarPatients([]);
  }

  function onSubmit(values: FormValues) {
    createConsultation.mutate({
      data: {
        patientName: values.patientName,
        patientId: values.patientId || null,
      }
    });
  }

  return (
    <div className="flex justify-center items-center min-h-[calc(100vh-120px)] p-4">
      <Card className="w-full max-w-lg bg-white dark:bg-slate-900 border-0 shadow-premium rounded-2xl overflow-hidden relative">
        <CardHeader className="space-y-2 pt-8 px-6 sm:px-8">
          <CardTitle className="text-2xl font-black tracking-tight text-foreground flex items-center gap-2" data-testid="text-new-consultation-title">
            <Plus className="w-6 h-6 text-teal-600" /> Start Session
          </CardTitle>
          <CardDescription className="text-sm text-muted-foreground font-medium">
            Initialize your clinical AI copilot by entering patient details.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-6 sm:px-8 pb-6">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6" id="new-consultation-form">
              <FormField
                control={form.control}
                name="patientName"
                render={({ field }) => (
                  <FormItem className="space-y-1.5">
                    <FormLabel className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Patient Name</FormLabel>
                    <FormControl>
                      <div className="relative">
                        <Input
                          placeholder="e.g. John Doe"
                          {...field}
                          onChange={(e) => { field.onChange(e); onNameChange(e.target.value); }}
                          data-testid="input-patient-name"
                          autoFocus
                          autoComplete="off"
                          className="h-11 border-slate-200/80 focus:border-teal-500/60 focus:ring-teal-500/10 rounded-xl text-sm"
                        />
                        {isSearching && (
                          <span className="absolute right-3 top-3.5">
                            <Loader2 className="h-4 w-4 animate-spin text-teal-600" />
                          </span>
                        )}
                      </div>
                    </FormControl>
                    <FormMessage />

                    {/* Similar patient suggestions */}
                    {similarPatients.length > 0 && !selectedExisting && (
                      <div className="mt-2 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-premium bg-white dark:bg-slate-900">
                        <div className="px-3.5 py-2 bg-amber-500/5 dark:bg-amber-950/20 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
                          <AlertCircle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                          <span className="text-xs text-amber-800 dark:text-amber-400 font-semibold">
                            Existing patient record detected
                          </span>
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800">
                          {similarPatients.map((p, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => selectExistingPatient(p)}
                              className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-teal-500/5 dark:hover:bg-teal-950/10 transition-colors group"
                              data-testid={`btn-existing-patient-${i}`}
                            >
                              <div className="flex items-center gap-3">
                                <div className="h-8 w-8 rounded-full bg-teal-500/10 text-teal-700 flex items-center justify-center font-bold text-xs flex-shrink-0">
                                  {p.patientName.charAt(0).toUpperCase()}
                                </div>
                                <div>
                                  <p className="text-sm font-semibold text-foreground">{p.patientName}</p>
                                  <p className="text-[11px] text-muted-foreground font-medium">
                                    {p.visitCount} prior visit{p.visitCount !== 1 ? "s" : ""}
                                    {p.patientId ? ` · ID: ${p.patientId}` : ""}
                                  </p>
                                </div>
                              </div>
                              <ChevronRight className="h-4 w-4 text-slate-400 group-hover:text-teal-700 group-hover:translate-x-0.5 transition-all" />
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => setSimilarPatients([])}
                          className="w-full text-xs text-center text-teal-700 hover:text-teal-800 bg-slate-50/50 hover:bg-slate-50 dark:bg-slate-900/30 dark:hover:bg-slate-900 px-3 py-2.5 font-semibold transition-colors border-t border-slate-100 dark:border-slate-800"
                        >
                          Create as new patient instead
                        </button>
                      </div>
                    )}

                    {/* Existing patient linked */}
                    {selectedExisting && (
                      <div className="mt-2 flex items-center gap-3 rounded-xl px-4 py-2.5 bg-emerald-500/5 dark:bg-emerald-950/25 border border-emerald-500/10">
                        <UserCheck className="h-4 w-4 text-emerald-600 flex-shrink-0" />
                        <div className="flex-1 text-xs">
                          <span className="font-bold text-emerald-800 dark:text-emerald-400">Linked to returning patient</span>
                          <span className="text-emerald-600/80 dark:text-emerald-500/80 ml-1.5 font-medium">· {selectedExisting.visitCount} visits found</span>
                        </div>
                        <Badge variant="secondary" className="text-[9px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20 uppercase tracking-wider font-bold">
                          Returning
                        </Badge>
                      </div>
                    )}
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="patientId"
                render={({ field }) => (
                  <FormItem className="space-y-1.5">
                    <FormLabel className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Patient ID <span className="text-muted-foreground/60 font-normal lowercase">(optional)</span></FormLabel>
                    <FormControl>
                      <Input 
                        placeholder="e.g. PID-1002" 
                        {...field} 
                        data-testid="input-patient-id"
                        className="h-11 border-slate-200/80 focus:border-teal-500/60 focus:ring-teal-500/10 rounded-xl text-sm"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </form>
          </Form>
        </CardContent>
        <CardFooter className="flex justify-between border-t border-slate-100 dark:border-slate-800/60 p-6 bg-slate-50/30 dark:bg-slate-900/10">
          <Button variant="ghost" onClick={() => setLocation("/")} data-testid="button-cancel-new" className="text-slate-500 hover:text-slate-800 font-semibold text-xs uppercase tracking-wider">
            Cancel
          </Button>
          <Button
            type="submit"
            form="new-consultation-form"
            disabled={createConsultation.isPending}
            data-testid="button-start-recording"
            className="shadow-premium bg-teal-700 hover:bg-teal-800 text-white border-0 transition-all duration-300 font-semibold rounded-xl h-11 px-5 animate-none"
          >
            {createConsultation.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <ArrowRight className="mr-2 h-4 w-4" />
            )}
            Start Recording
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
