import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft, Loader2, Users2, Pill, Activity, CalendarDays,
  AlertTriangle, ChevronRight, Brain,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getPatientTimeline, listPrescriptions } from "@/lib/api";
import { SESSION_TIDS } from "@/constants/testIds";

export default function PatientTimeline() {
  const { pk } = useParams();
  const [data, setData] = useState(null);
  const [rxs, setRxs] = useState([]);
  useEffect(() => {
    (async () => {
      try {
        const [t, r] = await Promise.all([
          getPatientTimeline(pk),
          listPrescriptions({ patient_key: pk }),
        ]);
        setData(t);
        setRxs(r || []);
      } catch (e) {
        toast.error("Patient not found");
      }
    })();
  }, [pk]);

  if (!data) {
    return (
      <div className="max-w-[1400px] mx-auto px-6 py-16 text-center">
        <Loader2 className="w-5 h-5 mx-auto animate-spin text-muted-foreground" />
      </div>
    );
  }

  const patientId = `PID-${(data.patient_key || "").toUpperCase().slice(0, 10)}`;
  return (
    <div data-testid={SESSION_TIDS.patientTimelineView} className="max-w-[1400px] mx-auto px-6 py-8">
      <div className="flex items-start gap-4 mb-6">
        <Link to="/patients" className="mt-2 text-muted-foreground hover:text-primary transition-colors">
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full flex items-center justify-center font-bold text-base"
               style={{ background: "hsl(163 38% 18%)", color: "white" }}>
            {(data.patient_name || "?").slice(0, 1).toUpperCase()}
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight leading-tight">
              {data.patient_name}
            </h1>
            <div className="text-xs font-mono-clin text-muted-foreground mt-1">
              {patientId} · {data.visit_count} visit(s) ·
              first {data.first_visit_at ? new Date(data.first_visit_at).toLocaleDateString() : "—"} ·
              last {data.last_visit_at ? new Date(data.last_visit_at).toLocaleDateString() : "—"}
            </div>
          </div>
        </div>
      </div>

      {/* Aggregate strips */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
        <AggCard title="Recurring Symptoms" icon={Activity} accent="hsl(163 38% 45%)">
          {data.aggregate.symptoms.length === 0 ? (
            <Empty text="No symptoms tracked yet." />
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {data.aggregate.symptoms.map((s) => (
                <span key={s.name} className="text-xs px-2 py-1 rounded-full border border-border bg-[hsl(163_30%_96%)]">
                  {s.name} <span className="text-muted-foreground">×{s.count}</span>
                </span>
              ))}
            </div>
          )}
        </AggCard>
        <AggCard title="Medications Given" icon={Pill} accent="hsl(35 65% 45%)">
          {data.aggregate.meds.length === 0 ? (
            <Empty text="No medications recorded." />
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {data.aggregate.meds.map((m) => (
                <span key={m.name} className="text-xs px-2 py-1 rounded-full border border-border bg-[hsl(35_65%_96%)]">
                  {m.name} <span className="text-muted-foreground">×{m.count}</span>
                </span>
              ))}
            </div>
          )}
        </AggCard>
        <AggCard title="Known Allergies + Concerns" icon={AlertTriangle} accent="hsl(10 55% 32%)">
          {(data.aggregate.allergies.length === 0 && data.aggregate.concerns.length === 0) ? (
            <Empty text="None recorded." />
          ) : (
            <div className="space-y-2">
              {data.aggregate.allergies.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {data.aggregate.allergies.map((a) => (
                    <span key={a} className="text-xs px-2 py-1 rounded-full border" style={{ borderColor: "hsl(10 45% 80%)", background: "hsl(10 45% 96%)" }}>
                      {a}
                    </span>
                  ))}
                </div>
              )}
              {data.aggregate.concerns.slice(0, 3).map((c, i) => (
                <div key={i} className="text-xs leading-snug">
                  <b className="text-[hsl(10_55%_32%)]">{c.title}</b> — {c.detail}
                </div>
              ))}
            </div>
          )}
        </AggCard>
      </div>

      {/* Visit timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6">
        <div className="rounded-xl border border-border bg-card">
          <div className="px-5 py-4 border-b border-border flex items-center gap-2">
            <CalendarDays className="w-4 h-4" />
            <span className="font-display font-bold text-sm">Consultation Timeline</span>
            <span className="ml-auto text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground">
              {data.sessions.length} visit(s)
            </span>
          </div>
          <ol className="p-5 space-y-3">
            {data.sessions.map((s) => {
              const clin = s.clinical || {};
              return (
                <li key={s.id} className="border-l-2 border-[hsl(163_30%_80%)] pl-4 relative">
                  <span className="absolute -left-[7px] top-1 w-3 h-3 rounded-full bg-[hsl(163_38%_18%)]" />
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div>
                      <div className="font-display font-bold text-sm">
                        {s.title || "Consultation"}
                        <span className="ml-2 text-[11px] font-mono-clin text-muted-foreground uppercase">
                          {s.status}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono-clin text-muted-foreground mt-0.5">
                        {new Date(s.created_at).toLocaleString()} · {s.segment_count || 0} segments
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Link to={`/sessions/${s.id}/summary`}>
                        <Button size="sm" variant="outline" className="rounded-full h-8 text-xs">
                          <Brain className="w-3 h-3" /> Summary
                        </Button>
                      </Link>
                      <Link to={`/sessions/${s.id}`}>
                        <Button size="sm" variant="ghost" className="rounded-full h-8 text-xs">
                          Transcript <ChevronRight className="w-3 h-3" />
                        </Button>
                      </Link>
                    </div>
                  </div>
                  {clin.diagnosis && (
                    <div className="mt-1 text-sm">
                      <b>Dx:</b> {clin.diagnosis}
                    </div>
                  )}
                  {(clin.symptoms || []).length > 0 && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      {(clin.symptoms || []).slice(0, 5).map((x) => x.name).join(" · ")}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-card">
            <div className="px-4 py-3 border-b border-border flex items-center gap-2">
              <Pill className="w-4 h-4" />
              <span className="font-display font-bold text-sm">Prescriptions</span>
              <span className="ml-auto text-[10px] font-mono-clin text-muted-foreground uppercase tracking-widest">
                {rxs.length}
              </span>
            </div>
            <div className="p-3 space-y-2">
              {rxs.length === 0 && (
                <div className="text-xs text-muted-foreground p-2">No prescriptions yet for this patient.</div>
              )}
              {rxs.map((rx) => (
                <Link
                  key={rx.id}
                  to={`/prescriptions/${rx.id}`}
                  className="block px-2 py-1.5 rounded-md hover:bg-[hsl(40_15%_94%)] transition-colors"
                >
                  <div className="text-sm font-semibold">{rx.diagnosis || "Prescription"}</div>
                  <div className="text-[10px] font-mono-clin text-muted-foreground">
                    {new Date(rx.created_at).toLocaleDateString()} · {(rx.meds || []).length} med(s)
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function AggCard({ title, icon: Icon, accent, children }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="text-[10px] font-mono-clin uppercase tracking-widest mb-3 flex items-center gap-1.5" style={{ color: accent }}>
        <Icon className="w-3.5 h-3.5" /> {title}
      </div>
      {children}
    </div>
  );
}
function Empty({ text }) {
  return <div className="text-xs text-muted-foreground italic">{text}</div>;
}
