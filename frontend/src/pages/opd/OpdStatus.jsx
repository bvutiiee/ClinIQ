import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import {
  Activity, Loader2, AlertCircle, Clock, PhoneCall, Stethoscope,
  CheckCircle2, XCircle, RotateCw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { opdGetRegistration } from "@/lib/api";
import { DEPARTMENTS } from "@/constants/opd";

const STATUS_META = {
  waiting: {
    text: "Waiting in queue", tone: "bg-amber-50 text-amber-900 border-amber-200",
    icon: Clock, hero: "Sit tight — you'll be called soon.",
  },
  called: {
    text: "You're being called!", tone: "bg-blue-50 text-blue-900 border-blue-200",
    icon: PhoneCall, hero: "Head to the consultation room.",
  },
  "in-consult": {
    text: "In consultation", tone: "bg-indigo-50 text-indigo-900 border-indigo-200",
    icon: Stethoscope, hero: "You're with the doctor now.",
  },
  done: {
    text: "Consultation completed", tone: "bg-emerald-50 text-emerald-900 border-emerald-200",
    icon: CheckCircle2, hero: "Thanks for visiting. Check your SMS for prescriptions.",
  },
  skipped: {
    text: "Skipped", tone: "bg-slate-50 text-slate-700 border-slate-200",
    icon: XCircle, hero: "Please contact reception.",
  },
  "no-show": {
    text: "Marked no-show", tone: "bg-red-50 text-red-900 border-red-200",
    icon: XCircle, hero: "Please contact reception to re-register.",
  },
};

const OPD_STATUS_TIDS = {
  root:      "opd-status-root",
  loading:   "opd-status-loading",
  error:     "opd-status-error",
  token:     "opd-status-token",
  status:    "opd-status-badge",
  ahead:     "opd-status-ahead",
  refresh:   "opd-status-refresh",
};

/**
 * Public patient-facing OPD status page.
 * Route: /opd/status/:regId
 * Uses GET /api/opd/queue/{registration_id} which is public.
 * Auto-refreshes every 10s so patients can watch their position drop.
 */
export default function OpdStatus() {
  const { regId } = useParams();
  const [reg, setReg] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [ahead, setAhead] = useState(null);   // simple "N ahead of you" heuristic
  const [tickSec, setTickSec] = useState(0);

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const r = await opdGetRegistration(regId);
        if (!alive) return;
        setReg(r);
        setError(null);
        // Compute an approximate queue position for a rough "N ahead"
        // fallback until we have a proper per-registration position endpoint.
        // We only compute if the record is still waiting/called.
        if (r.status === "waiting" || r.status === "called") {
          // token_number gives ordering within same dept+date
          setAhead(null); // hide "N ahead" until we can compute cheaply
        } else {
          setAhead(null);
        }
      } catch (e) {
        if (!alive) return;
        setError(e?.response?.data?.detail || e.message || "not found");
      } finally {
        if (alive) setLoading(false);
      }
    }
    load();
    const t = setInterval(load, 10_000);
    return () => { alive = false; clearInterval(t); };
  }, [regId]);

  useEffect(() => {
    const t = setInterval(() => setTickSec(s => s + 1), 1000);
    return () => clearInterval(t);
  }, []);

  if (loading && !reg) {
    return (
      <Shell>
        <div className="text-center py-24 text-muted-foreground" data-testid={OPD_STATUS_TIDS.loading}>
          <Loader2 className="w-6 h-6 mx-auto animate-spin mb-3" />
          Looking up your token…
        </div>
      </Shell>
    );
  }

  if (error || !reg) {
    return (
      <Shell>
        <div className="text-center py-24 max-w-md mx-auto" data-testid={OPD_STATUS_TIDS.error}>
          <div className="w-14 h-14 mx-auto rounded-full bg-red-50 border border-red-200 flex items-center justify-center mb-4">
            <AlertCircle className="w-6 h-6 text-red-600" />
          </div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight">Token not found</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            The QR link may be malformed. Please ask reception.
          </p>
        </div>
      </Shell>
    );
  }

  const meta = STATUS_META[reg.status] || STATUS_META.waiting;
  const Icon = meta.icon;
  const depLabel = DEPARTMENTS.find(d => d.value === reg.department)?.label || reg.department;
  const created = new Date(reg.created_at);
  const now = new Date();
  const waitedMin = Math.max(0, Math.round((now.getTime() - created.getTime()) / 60000));

  return (
    <Shell>
      <div data-testid={OPD_STATUS_TIDS.root} className="space-y-6">
        <div className="rounded-2xl bg-gradient-to-br from-[hsl(163_38%_18%)] to-[hsl(163_38%_28%)] text-white p-6 shadow-xl">
          <div className="text-[10px] font-mono-clin uppercase tracking-widest opacity-70">
            YOUR TOKEN
          </div>
          <div
            className="font-display text-5xl sm:text-6xl font-extrabold tracking-tight mt-1"
            data-testid={OPD_STATUS_TIDS.token}
          >
            {reg.token_display || reg.token_number}
          </div>
          <div className="mt-2 text-sm opacity-80">{reg.name} · {depLabel}</div>
        </div>

        <div className={`rounded-xl border ${meta.tone} p-5 flex items-start gap-3`}>
          <Icon className="w-6 h-6 shrink-0 mt-0.5" />
          <div className="flex-1">
            <div
              className="font-display font-bold text-lg leading-tight"
              data-testid={OPD_STATUS_TIDS.status}
            >
              {meta.text}
            </div>
            <div className="text-sm mt-1 opacity-90">{meta.hero}</div>
            {ahead != null && (
              <div className="text-sm mt-2" data-testid={OPD_STATUS_TIDS.ahead}>
                <b>{ahead}</b> {ahead === 1 ? "person" : "people"} ahead of you
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 space-y-3 text-sm">
          <Row label="Registered at">
            {created.toLocaleString(undefined, {
              weekday: "short", day: "2-digit", month: "short",
              hour: "2-digit", minute: "2-digit",
            })}
          </Row>
          <Row label="Waited so far">
            {waitedMin < 1 ? "just now" : `${waitedMin} min`}
          </Row>
          <Row label="Complaint" pre>
            {reg.complaint}
          </Row>
          {reg.doctor_name && (
            <Row label="Doctor">{reg.doctor_name}</Row>
          )}
        </div>

        <div className="flex justify-center">
          <Button
            variant="outline"
            className="rounded-full"
            onClick={() => window.location.reload()}
            data-testid={OPD_STATUS_TIDS.refresh}
          >
            <RotateCw className="w-3.5 h-3.5" /> Refresh now
          </Button>
        </div>
        <div className="text-[10px] font-mono-clin text-center text-muted-foreground pt-2">
          auto-refreshing · tick {tickSec}s
        </div>
      </div>
    </Shell>
  );
}

function Row({ label, children, pre }) {
  return (
    <div className="flex gap-3">
      <div className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground min-w-[100px] pt-0.5">
        {label}
      </div>
      <div className={`flex-1 ${pre ? "whitespace-pre-wrap" : ""}`}>{children}</div>
    </div>
  );
}

function Shell({ children }) {
  return (
    <div className="min-h-screen bg-[hsl(40_20%_98%)]">
      <header className="border-b border-border bg-white/70 backdrop-blur">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-2">
          <span className="w-8 h-8 rounded-md flex items-center justify-center" style={{ background: "hsl(163 38% 18%)" }}>
            <Activity className="w-4 h-4 text-white" />
          </span>
          <div>
            <div className="font-display text-sm font-extrabold tracking-tight leading-none">
              CliniQ<span className="text-[hsl(10_45%_56%)]">.</span> OPD Status
            </div>
            <div className="text-[9px] font-mono-clin uppercase tracking-widest text-muted-foreground mt-0.5">
              queue lookup · scanned from your token
            </div>
          </div>
        </div>
      </header>
      <main className="max-w-2xl mx-auto px-4 py-6">{children}</main>
    </div>
  );
}
