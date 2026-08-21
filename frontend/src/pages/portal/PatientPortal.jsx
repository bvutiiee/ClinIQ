import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import {
  Activity, Download, Loader2, AlertCircle, User, Pill, FileText, History, Clock, ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { portalRead, portalRxPdfUrl, portalSessionPdfUrl } from "@/lib/api";
import ECGLine from "@/components/decor/ECGLine";
import LiveDot from "@/components/decor/LiveDot";

const PORTAL_TIDS = {
  root:       "patient-portal-root",
  loading:    "patient-portal-loading",
  error:      "patient-portal-error",
  patientName:"patient-portal-name",
  tabSummary: "portal-tab-summary",
  tabRx:      "portal-tab-rx",
  tabHistory: "portal-tab-history",
  rxDownload: "portal-rx-download",
  reportDownload: "portal-report-download",
  expiryChip: "portal-expiry-chip",
};

/**
 * Patient-facing portal (no login).
 * Route: /portal/:token
 * Layout:
 *  - Mobile-first, single-column, generous whitespace.
 *  - Header with doctor & expiry.
 *  - 3 tabs: Summary · Prescriptions · Visit history
 */
export default function PatientPortal() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true); setError(null);
      try {
        const r = await portalRead(token);
        if (!alive) return;
        setData(r);
      } catch (e) {
        if (!alive) return;
        const msg = e?.response?.data?.detail || e.message;
        setError(msg || "link invalid");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [token]);

  if (loading) {
    return (
      <PortalShell>
        <div className="text-center py-24 text-muted-foreground" data-testid={PORTAL_TIDS.loading}>
          <Loader2 className="w-6 h-6 mx-auto animate-spin mb-3" />
          Opening your records…
        </div>
      </PortalShell>
    );
  }

  if (error || !data) {
    return (
      <PortalShell>
        <div className="text-center py-24 max-w-md mx-auto" data-testid={PORTAL_TIDS.error}>
          <div className="w-14 h-14 mx-auto rounded-full bg-red-50 border border-red-200 flex items-center justify-center mb-4">
            <AlertCircle className="w-6 h-6 text-red-600" />
          </div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight">Link unavailable</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            {error || "This link has expired or been revoked. Please ask your doctor to send a new one."}
          </p>
        </div>
      </PortalShell>
    );
  }

  return <PortalMain token={token} data={data} />;
}

function PortalMain({ token, data }) {
  const p = data.patient;
  const inv = data.invite;
  const expiresAt = new Date(inv.expires_at);
  const hoursLeft = Math.max(0, Math.round((expiresAt.getTime() - Date.now()) / 3_600_000));

  return (
    <PortalShell>
      <div data-testid={PORTAL_TIDS.root} className="space-y-8">
        {/* Patient header */}
        <div className="rounded-2xl bg-gradient-to-br from-[hsl(163_38%_18%)] to-[hsl(163_38%_28%)] text-white p-6 shadow-xl relative overflow-hidden">
          {/* animated ECG strip */}
          <div className="absolute inset-x-0 bottom-0" style={{ color: "hsl(163 55% 78%)" }}>
            <div className="ecg-strip"><ECGLine height={40} strokeWidth={1.4} opacity={0.5} /></div>
          </div>
          <div className="text-[10px] font-mono-clin uppercase tracking-widest opacity-70 flex items-center gap-1.5">
            <ShieldCheck className="w-3 h-3" /> secure link · signed by your doctor
          </div>
          <div className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tracking-tight" data-testid={PORTAL_TIDS.patientName}>
            Hi, {p?.name || "there"}
          </div>
          <div className="mt-1 text-sm opacity-80 flex items-center gap-2">
            Shared by <b>{inv.doctor_name || "your doctor"}</b>
            <LiveDot color="hsl(163 55% 80%)" size={5} />
          </div>
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            <Badge
              variant="outline"
              className="bg-white/10 text-white border-white/30"
              data-testid={PORTAL_TIDS.expiryChip}
            >
              <Clock className="w-3 h-3" /> expires in {hoursLeft}h
            </Badge>
            <Badge variant="outline" className="bg-white/10 text-white border-white/30">
              {inv.view_count} view{inv.view_count === 1 ? "" : "s"}
            </Badge>
          </div>
        </div>

        {/* Tabs */}
        <Tabs defaultValue="summary" className="w-full">
          <TabsList className="w-full grid grid-cols-3">
            <TabsTrigger value="summary" data-testid={PORTAL_TIDS.tabSummary}>
              <FileText className="w-3.5 h-3.5" /> <span className="ml-1">Summary</span>
            </TabsTrigger>
            <TabsTrigger value="rx" data-testid={PORTAL_TIDS.tabRx}>
              <Pill className="w-3.5 h-3.5" /> <span className="ml-1">Prescriptions</span>
            </TabsTrigger>
            <TabsTrigger value="history" data-testid={PORTAL_TIDS.tabHistory}>
              <History className="w-3.5 h-3.5" /> <span className="ml-1">History</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="summary" className="mt-6">
            <SummaryTab token={token} data={data} />
          </TabsContent>
          <TabsContent value="rx" className="mt-6">
            <RxTab token={token} data={data} />
          </TabsContent>
          <TabsContent value="history" className="mt-6">
            <HistoryTab data={data} />
          </TabsContent>
        </Tabs>
      </div>
    </PortalShell>
  );
}

function SummaryTab({ token, data }) {
  const primary = data.sessions?.[0];
  const clinical = data.primary_clinical || {};
  const segs = data.primary_segments || [];

  if (!primary) {
    return <EmptyState icon={FileText} message="No visit summary shared yet." />;
  }
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-card p-5">
        <div className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground">
          {new Date(primary.created_at).toLocaleDateString()}
        </div>
        <div className="font-display font-bold text-lg mt-1">
          {primary.title || "Consultation"}
        </div>

        {clinical.symptoms?.length > 0 && (
          <Section title="Symptoms discussed">
            <div className="flex flex-wrap gap-1.5">
              {clinical.symptoms.map((s, i) => (
                <Badge key={i} variant="outline" className="border-[hsl(163_30%_60%)] bg-[hsl(163_30%_96%)] text-[hsl(163_38%_18%)]">
                  {typeof s === "string" ? s : s.text || s.name || JSON.stringify(s)}
                </Badge>
              ))}
            </div>
          </Section>
        )}
        {clinical.medications?.length > 0 && (
          <Section title="Medications mentioned">
            <ul className="text-sm space-y-1 list-disc pl-5">
              {clinical.medications.map((m, i) => (
                <li key={i}>{typeof m === "string" ? m : m.name}</li>
              ))}
            </ul>
          </Section>
        )}
        {clinical.risk_level && (
          <Section title="Assessment">
            <Badge className={
              clinical.risk_level === "high" ? "bg-red-100 text-red-800 border-red-300"
              : clinical.risk_level === "moderate" ? "bg-amber-100 text-amber-800 border-amber-300"
              : "bg-emerald-100 text-emerald-800 border-emerald-300"
            }>
              {clinical.risk_level.toUpperCase()}
            </Badge>
            {clinical.risk_rationale && (
              <p className="text-sm text-muted-foreground mt-2">{clinical.risk_rationale}</p>
            )}
          </Section>
        )}
        {segs.length > 0 && (
          <Section title="Transcript excerpt">
            <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
              {segs.slice(0, 20).map((s, i) => (
                <div key={i} className="text-sm">
                  <span className="text-xs font-mono-clin text-muted-foreground mr-2">
                    {s.speaker_label || s.speaker_id}
                  </span>
                  {s.text}
                </div>
              ))}
              {segs.length > 20 && (
                <div className="text-xs text-muted-foreground pt-1">
                  … and {segs.length - 20} more. Download the PDF for the full transcript.
                </div>
              )}
            </div>
          </Section>
        )}

        <div className="mt-6">
          <Button asChild variant="outline" className="rounded-full" data-testid={"portal-report-download"}>
            <a href={portalSessionPdfUrl(token, primary.id)} target="_blank" rel="noreferrer">
              <Download className="w-3.5 h-3.5" /> Download visit report (PDF)
            </a>
          </Button>
        </div>
      </div>
    </div>
  );
}

function RxTab({ token, data }) {
  const list = data.prescriptions || [];
  if (list.length === 0) return <EmptyState icon={Pill} message="No prescriptions yet." />;
  return (
    <div className="space-y-4">
      {list.map(rx => (
        <div key={rx.id} className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground">
                {new Date(rx.created_at).toLocaleDateString()} · {rx.doctor_name || "Doctor"}
              </div>
              <div className="font-display font-bold text-lg mt-1">
                {rx.diagnosis || "Prescription"}
              </div>
            </div>
            <Button
              asChild
              variant="outline"
              size="sm"
              className="rounded-full shrink-0"
              data-testid={"portal-rx-download-" + rx.id}
            >
              <a href={portalRxPdfUrl(token, rx.id)} target="_blank" rel="noreferrer">
                <Download className="w-3.5 h-3.5" /> PDF
              </a>
            </Button>
          </div>

          {(rx.meds || []).length > 0 && (
            <div className="mt-4 divide-y divide-border">
              {rx.meds.map((m, i) => (
                <div key={i} className="py-2 grid grid-cols-[1fr_auto] gap-3">
                  <div>
                    <div className="font-semibold text-sm">{m.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {[m.dosage, m.frequency, m.duration].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {rx.instructions && (
            <Section title="Instructions">
              <p className="text-sm whitespace-pre-wrap">{rx.instructions}</p>
            </Section>
          )}
          {rx.follow_up && (
            <Section title="Follow-up">
              <p className="text-sm">{rx.follow_up}</p>
            </Section>
          )}
        </div>
      ))}
    </div>
  );
}

function HistoryTab({ data }) {
  const list = data.sessions || [];
  if (list.length === 0) return <EmptyState icon={History} message="No past visits." />;
  return (
    <div className="space-y-3">
      {list.map(s => (
        <div key={s.id} className="rounded-xl border border-border bg-card p-4 flex items-start gap-3">
          <div className="w-10 h-10 rounded-md bg-[hsl(163_30%_92%)] flex items-center justify-center shrink-0">
            <User className="w-4 h-4 text-[hsl(163_38%_18%)]" />
          </div>
          <div className="flex-1">
            <div className="font-semibold text-sm">{s.title || "Consultation"}</div>
            <div className="text-xs text-muted-foreground mt-0.5">
              {new Date(s.created_at).toLocaleString()} · {s.doctor_name || "Doctor"}
            </div>
            {s.clinical?.summary && (
              <p className="text-sm text-muted-foreground mt-2 line-clamp-2">
                {s.clinical.summary}
              </p>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function Section({ title, children }) {
  return (
    <div className="mt-4">
      <div className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground mb-1.5">
        {title}
      </div>
      {children}
    </div>
  );
}

function EmptyState({ icon: Icon, message }) {
  return (
    <div className="text-center py-16 text-muted-foreground">
      <Icon className="w-8 h-8 mx-auto mb-3 opacity-40" />
      <div className="text-sm">{message}</div>
    </div>
  );
}

function PortalShell({ children }) {
  return (
    <div className="min-h-screen bg-[hsl(40_20%_98%)]">
      <header className="border-b border-border bg-white/70 backdrop-blur">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-2">
          <span className="w-8 h-8 rounded-md flex items-center justify-center" style={{ background: "hsl(163 38% 18%)" }}>
            <Activity className="w-4 h-4 text-white" />
          </span>
          <div>
            <div className="font-display text-sm font-extrabold tracking-tight leading-none">
              CliniQ<span className="text-[hsl(10_45%_56%)]">.</span> Patient Portal
            </div>
            <div className="text-[9px] font-mono-clin uppercase tracking-widest text-muted-foreground mt-0.5">
              your records · secure link
            </div>
          </div>
        </div>
      </header>
      <main className="max-w-2xl mx-auto px-4 py-6">{children}</main>
      <footer className="text-[10px] font-mono-clin text-center text-muted-foreground py-6 border-t border-border/60 mt-8">
        Signed by your doctor · encrypted in transit · do not share this link publicly
      </footer>
    </div>
  );
}
