import React, { useState, useEffect } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Settings2, Trash2, Plus, Sparkles,
  Building, Phone, Clock, FileText, CheckCircle2, Languages
} from "lucide-react";

interface ClinicSettings {
  doctorName: string;
  doctorRegNo: string;
  doctorQualifications: string;
  clinicName: string;
  clinicAddress: string;
  clinicContact: string;
  clinicTimings: string;
}

interface CustomVocab {
  id: number;
  term: string;
  replacement: string;
  type: "term" | "abbreviation";
}

export default function Settings() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<"letterhead" | "vocab">("letterhead");
  const [isLoading, setIsLoading] = useState(true);
  
  // Settings Form State
  const [settings, setSettings] = useState<ClinicSettings>({
    doctorName: "",
    doctorRegNo: "",
    doctorQualifications: "",
    clinicName: "",
    clinicAddress: "",
    clinicContact: "",
    clinicTimings: ""
  });

  // Vocab State
  const [vocabList, setVocabList] = useState<CustomVocab[]>([]);
  const [newTerm, setNewTerm] = useState("");
  const [newReplacement, setNewReplacement] = useState("");
  const [vocabType, setVocabType] = useState<"term" | "abbreviation">("term");

  useEffect(() => {
    const base = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";
    
    // Load Settings
    const fetchSettings = fetch(`${base}/api/clinic-settings`)
      .then(r => r.json())
      .then(data => setSettings(data));

    // Load Custom Vocabulary
    const fetchVocab = fetch(`${base}/api/custom-vocab`)
      .then(r => r.json())
      .then(data => setVocabList(data));

    Promise.all([fetchSettings, fetchVocab])
      .finally(() => setIsLoading(false));
  }, []);

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const base = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";
    fetch(`${base}/api/clinic-settings`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings)
    })
      .then(r => {
        if (!r.ok) throw new Error("Failed to save settings");
        return r.json();
      })
      .then(data => {
        setSettings(data);
        toast({ title: "Settings Saved", description: "Clinic letterhead configuration updated successfully." });
      })
      .catch(() => {
        toast({ title: "Save Failed", description: "Could not update clinic settings.", variant: "destructive" });
      });
  };

  const handleAddVocab = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTerm.trim() || !newReplacement.trim()) return;

    const base = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";
    fetch(`${base}/api/custom-vocab`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        term: newTerm,
        replacement: newReplacement,
        type: vocabType
      })
    })
      .then(r => {
        if (!r.ok) throw new Error("Failed to add term");
        return r.json();
      })
      .then(item => {
        setVocabList(prev => [item, ...prev]);
        setNewTerm("");
        setNewReplacement("");
        toast({ title: "Vocabulary Added", description: `Added "${newTerm}" successfully.` });
      })
      .catch(() => {
        toast({ title: "Addition Failed", description: "Could not add vocabulary mapping.", variant: "destructive" });
      });
  };

  const handleDeleteVocab = (id: number, termName: string) => {
    const base = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";
    fetch(`${base}/api/custom-vocab/${id}`, { method: "DELETE" })
      .then(r => {
        if (!r.ok) throw new Error("Delete failed");
        setVocabList(prev => prev.filter(v => v.id !== id));
        toast({ title: "Vocabulary Removed", description: `Deleted "${termName}".` });
      })
      .catch(() => {
        toast({ title: "Delete Failed", description: "Could not remove vocabulary mapping.", variant: "destructive" });
      });
  };

  const inputStyle = "w-full text-sm border-0 border-b border-slate-200 dark:border-slate-800 rounded-none bg-transparent py-2.5 px-1 focus:border-teal-500 focus:ring-0 focus:outline-none transition-colors text-foreground placeholder:text-muted-foreground/40";
  const labelStyle = "text-[10px] font-bold uppercase tracking-widest text-muted-foreground/75 block mb-1";

  if (isLoading) {
    return (
      <div className="space-y-6 pb-12">
        <h1 className="text-3xl font-black tracking-tight text-slate-900 dark:text-white">Clinic Configuration</h1>
        <Card className="h-64 flex items-center justify-center bg-white dark:bg-slate-900 border-0 shadow-premium rounded-2xl">
          <p className="text-muted-foreground text-sm font-medium">Loading configurations...</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
          <Settings2 className="h-8 w-8 text-teal-600" /> Clinic Configuration
        </h1>
        <p className="text-muted-foreground mt-1.5 text-sm font-medium">Configure print branding parameters and transcription vocabulary mappings.</p>
      </div>

      {/* Modern Tabs */}
      <div className="flex border-b border-slate-200/60 dark:border-slate-800 gap-4">
        <button
          onClick={() => setActiveTab("letterhead")}
          className={`pb-3.5 font-bold text-sm transition-all border-b-2 relative -mb-[2px] cursor-pointer ${
            activeTab === "letterhead"
              ? "border-teal-600 text-teal-700 dark:text-teal-400"
              : "border-transparent text-muted-foreground/75 hover:text-foreground"
          }`}
        >
          Letterhead Branding
        </button>
        <button
          onClick={() => setActiveTab("vocab")}
          className={`pb-3.5 font-bold text-sm transition-all border-b-2 relative -mb-[2px] cursor-pointer ${
            activeTab === "vocab"
              ? "border-teal-600 text-teal-700 dark:text-teal-400"
              : "border-transparent text-muted-foreground/75 hover:text-foreground"
          }`}
        >
          Indic Vocab & Mappings ({vocabList.length})
        </button>
      </div>

      {activeTab === "letterhead" ? (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-8 items-start">
          {/* Settings Form */}
          <Card className="lg:col-span-3 bg-white dark:bg-slate-900 border-0 shadow-premium rounded-2xl overflow-hidden">
            <CardHeader className="py-4 px-6 border-b border-slate-100 dark:border-slate-800 bg-teal-500/[0.02]">
              <CardTitle className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400 flex items-center gap-2">
                <Building className="h-4 w-4" /> Letterhead Parameters
              </CardTitle>
              <CardDescription className="text-xs">Setup doctor profile details printed on physical prescriptions.</CardDescription>
            </CardHeader>
            <CardContent className="p-6">
              <form onSubmit={handleSaveSettings} className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="space-y-1">
                    <label className={labelStyle}>Doctor Name</label>
                    <input
                      type="text"
                      value={settings.doctorName}
                      onChange={e => setSettings(prev => ({ ...prev, doctorName: e.target.value }))}
                      required
                      placeholder="e.g. Dr. Sharma"
                      className={inputStyle}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className={labelStyle}>Registration Number</label>
                    <input
                      type="text"
                      value={settings.doctorRegNo}
                      onChange={e => setSettings(prev => ({ ...prev, doctorRegNo: e.target.value }))}
                      required
                      placeholder="e.g. MCI-12345"
                      className={inputStyle}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className={labelStyle}>Qualifications & Degrees</label>
                  <input
                    type="text"
                    value={settings.doctorQualifications}
                    onChange={e => setSettings(prev => ({ ...prev, doctorQualifications: e.target.value }))}
                    required
                    placeholder="e.g. MBBS, MD (General Medicine)"
                    className={inputStyle}
                  />
                </div>

                <div className="space-y-1">
                  <label className={labelStyle}>Clinic Name</label>
                  <input
                    type="text"
                    value={settings.clinicName}
                    onChange={e => setSettings(prev => ({ ...prev, clinicName: e.target.value }))}
                    required
                    placeholder="e.g. ClinIQ Family Clinic"
                    className={inputStyle}
                  />
                </div>

                <div className="space-y-1">
                  <label className={labelStyle}>Clinic Address</label>
                  <textarea
                    value={settings.clinicAddress}
                    onChange={e => setSettings(prev => ({ ...prev, clinicAddress: e.target.value }))}
                    required
                    rows={2}
                    placeholder="Clinic street address, city, state"
                    className={`${inputStyle} resize-none`}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="space-y-1">
                    <label className={labelStyle}>Contact Number</label>
                    <input
                      type="text"
                      value={settings.clinicContact}
                      onChange={e => setSettings(prev => ({ ...prev, clinicContact: e.target.value }))}
                      required
                      placeholder="e.g. +91 98765 43210"
                      className={inputStyle}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className={labelStyle}>Clinic Timings</label>
                    <input
                      type="text"
                      value={settings.clinicTimings}
                      onChange={e => setSettings(prev => ({ ...prev, clinicTimings: e.target.value }))}
                      required
                      placeholder="e.g. Mon - Sat: 9:00 AM - 1:00 PM"
                      className={inputStyle}
                    />
                  </div>
                </div>

                <div className="pt-4 flex justify-end">
                  <Button type="submit" size="lg" className="w-full sm:w-auto shadow-premium bg-teal-700 hover:bg-teal-800 border-0 text-white rounded-xl">
                    <CheckCircle2 className="h-4 w-4 mr-2" /> Save Clinic Settings
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Letterhead Preview */}
          <div className="lg:col-span-2 flex flex-col gap-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground/70 px-1">Prescription Branding Preview</h3>
            <div className="border border-slate-100 dark:border-slate-800/80 rounded-2xl bg-white p-6 shadow-premium relative overflow-hidden flex flex-col min-h-[300px] text-slate-800">
              
              {/* Header block */}
              <div className="flex justify-between items-start gap-4 pb-4 border-b border-slate-100">
                <div className="flex gap-2 items-center">
                  <div className="h-8 w-8 rounded bg-teal-750 flex items-center justify-center font-bold text-white text-base">
                    Rx
                  </div>
                  <div>
                    <h4 className="font-extrabold text-sm text-teal-950 tracking-tight leading-tight">
                      {settings.clinicName || "ClinIQ Family Clinic"}
                    </h4>
                    <p className="text-[10px] text-slate-400 mt-0.5 max-w-[150px] truncate leading-tight">
                      {settings.clinicAddress || "Bhubaneswar, Odisha"}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <h5 className="font-bold text-xs text-slate-900 leading-tight">
                    {settings.doctorName || "Dr. Sharma"}
                  </h5>
                  <p className="text-[9.5px] text-teal-700 font-semibold leading-tight mt-0.5">
                    {settings.doctorQualifications || "MBBS, MD"}
                  </p>
                  <span className="text-[8px] bg-slate-50 px-1.5 py-0.5 rounded-full inline-block mt-1 font-mono text-slate-400 border border-slate-100">
                    Reg: {settings.doctorRegNo || "MCI-12345"}
                  </span>
                </div>
              </div>
              
              {/* Dummy contents */}
              <div className="flex-1 py-8 flex flex-col justify-center items-center text-center opacity-30 select-none">
                <FileText className="h-10 w-10 text-teal-700 mb-2" />
                <p className="text-[10.5px] font-semibold tracking-wider uppercase text-slate-950">Prescription Sheet Details</p>
                <p className="text-[9.5px] mt-1">Patient findings & medications table will render here</p>
              </div>

              {/* Footer block */}
              <div className="border-t border-slate-100 pt-3 flex justify-between items-center text-[8.5px] text-slate-400">
                <div className="flex flex-col gap-0.5">
                  <span className="flex items-center gap-1 font-medium">{settings.clinicContact || "+91 98765 43210"}</span>
                  <span className="flex items-center gap-1 font-medium">{settings.clinicTimings || "Mon - Sat"}</span>
                </div>
                <div className="flex flex-col items-end">
                  <div className="w-20 border-t border-slate-900 mt-2" />
                  <span className="font-semibold text-[8px] mt-1 text-slate-600">Doctor Signature</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-8 items-start">
          {/* Add Vocab Form */}
          <Card className="lg:col-span-2 bg-white dark:bg-slate-900 border-0 shadow-premium rounded-2xl overflow-hidden">
            <CardHeader className="py-4 px-6 border-b border-slate-100 dark:border-slate-800 bg-teal-500/[0.02]">
              <CardTitle className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400 flex items-center gap-2">
                <Plus className="h-4 w-4" /> Add Vocabulary Mapping
              </CardTitle>
              <CardDescription className="text-xs">Extend the ASR engine's clinical interpretation vocabulary.</CardDescription>
            </CardHeader>
            <CardContent className="p-5">
              <form onSubmit={handleAddVocab} className="space-y-6">
                <div className="space-y-1.5">
                  <label className={labelStyle}>Mapping Type</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setVocabType("term")}
                      className={`py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                        vocabType === "term"
                          ? "bg-teal-500/10 border-teal-500 text-teal-700 dark:text-teal-300 shadow-sm"
                          : "bg-transparent border-slate-200 dark:border-slate-800 text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      🗣️ Indic Term
                    </button>
                    <button
                      type="button"
                      onClick={() => setVocabType("abbreviation")}
                      className={`py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                        vocabType === "abbreviation"
                          ? "bg-teal-500/10 border-teal-500 text-teal-700 dark:text-teal-350 shadow-sm"
                          : "bg-transparent border-slate-200 dark:border-slate-800 text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      🔤 Abbreviation
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className={labelStyle}>
                    {vocabType === "term" ? "Colloquial / Regional Term" : "Abbreviation Key"}
                  </label>
                  <input
                    type="text"
                    value={newTerm}
                    onChange={e => setNewTerm(e.target.value)}
                    required
                    placeholder={vocabType === "term" ? "e.g. jwara, bukhar, pet dukhu" : "e.g. h/o, c/o, s/l"}
                    className={inputStyle}
                  />
                </div>

                <div className="space-y-1">
                  <label className={labelStyle}>Clinical English Equivalent</label>
                  <input
                    type="text"
                    value={newReplacement}
                    onChange={e => setNewReplacement(e.target.value)}
                    required
                    placeholder={vocabType === "term" ? "e.g. fever, abdominal pain" : "e.g. history of, complains of"}
                    className={inputStyle}
                  />
                </div>

                <Button type="submit" className="w-full shadow-premium bg-teal-700 hover:bg-teal-800 border-0 text-white rounded-xl h-10">
                  <Sparkles className="h-4 w-4 mr-2" /> Inject Vocabulary
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Vocab Mappings List */}
          <Card className="lg:col-span-3 bg-white dark:bg-slate-900 border-0 shadow-premium rounded-2xl overflow-hidden">
            <CardHeader className="py-4 px-6 border-b border-slate-100 dark:border-slate-800 bg-teal-500/[0.02] flex flex-row justify-between items-center">
              <div>
                <CardTitle className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400 flex items-center gap-2">
                  <Languages className="h-4 w-4" /> Active Custom Mappings
                </CardTitle>
                <CardDescription className="text-xs mt-0.5">Applied dynamically inside live transcription pipelines.</CardDescription>
              </div>
              <Badge variant="outline" className="text-[10px] font-bold px-2 py-0.5 bg-teal-500/5 border-teal-500/10 text-teal-700 dark:text-teal-400 rounded-full">
                {vocabList.length} Active
              </Badge>
            </CardHeader>
            <CardContent className="p-0">
              {vocabList.length === 0 ? (
                <div className="flex flex-col items-center justify-center p-12 text-center text-muted-foreground select-none">
                  <Languages className="h-10 w-10 opacity-20 mb-3 text-teal-500" />
                  <h4 className="font-bold text-sm text-foreground">No custom vocabularies added yet</h4>
                  <p className="text-xs mt-1 max-w-xs leading-normal">
                    Type a regional term (e.g. "bukhar") and its clinical equivalent (e.g. "fever") to extend the transcription engine.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[440px] overflow-y-auto">
                  {vocabList.map(v => (
                    <div key={v.id} className="p-4 flex items-center justify-between hover:bg-slate-500/[0.02] transition-colors">
                      <div className="flex items-center gap-3">
                        <Badge variant={v.type === "abbreviation" ? "secondary" : "outline"} className="text-[9px] font-bold tracking-wide uppercase px-2 py-0 bg-teal-500/5 text-teal-700 border-teal-500/10 rounded-full">
                          {v.type === "abbreviation" ? "Abbr" : "Regional"}
                        </Badge>
                        <div className="flex items-center gap-2 text-xs">
                          <code className="bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-xs font-mono font-bold text-foreground">
                            {v.term}
                          </code>
                          <span className="text-muted-foreground/50 text-[10px] font-bold">→</span>
                          <span className="font-semibold text-teal-700 dark:text-teal-400">{v.replacement}</span>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDeleteVocab(v.id, v.term)}
                        className="text-muted-foreground hover:text-destructive h-8 w-8 rounded-xl"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
