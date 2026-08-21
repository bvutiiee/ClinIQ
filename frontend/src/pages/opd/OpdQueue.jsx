import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Users, Clock, CheckCircle2, XCircle, PhoneCall, Play, RefreshCw, Filter,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { opdListQueue, opdUpdateStatus, opdStartConsultation } from "@/lib/api";
import { DEPARTMENTS, OPD_TIDS } from "@/constants/opd";
import ECGLine from "@/components/decor/ECGLine";
import LiveDot from "@/components/decor/LiveDot";
import VitalStat from "@/components/decor/VitalStat";

const STATUS_LABEL = {
  waiting:    { text: "Waiting",     tone: "bg-amber-100 text-amber-800 border-amber-200" },
  called:     { text: "Called",      tone: "bg-blue-100 text-blue-800 border-blue-200" },
  "in-consult": { text: "In consult", tone: "bg-indigo-100 text-indigo-800 border-indigo-200" },
  done:       { text: "Done",        tone: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  skipped:    { text: "Skipped",     tone: "bg-slate-100 text-slate-700 border-slate-200" },
  "no-show":  { text: "No-show",     tone: "bg-red-100 text-red-800 border-red-200" },
};

export default function OpdQueue() {
  const nav = useNavigate();
  const [items, setItems] = useState([]);
  const [stats, setStats] = useState({ waiting: 0, called: 0, "in-consult": 0, done: 0, total: 0 });
  const [dept, setDept] = useState("all");
  const [status, setStatus] = useState("all");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (dept !== "all") params.department = dept;
      if (status !== "all") params.status = status;
      const r = await opdListQueue(params);
      setItems(r.items || []);
      setStats(r.stats || {});
    } catch (e) {
      toast.error("Could not load queue", { description: e?.response?.data?.detail || e.message });
    } finally {
      setLoading(false);
    }
  }, [dept, status]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = setInterval(load, 10_000);   // gentle poll
    return () => clearInterval(t);
  }, [load]);

  async function updateStatus(reg, newStatus) {
    setBusyId(reg.id);
    try {
      await opdUpdateStatus(reg.id, { status: newStatus });
      toast.success(`${reg.token_display} → ${STATUS_LABEL[newStatus]?.text || newStatus}`);
      await load();
    } catch (e) {
      toast.error("Update failed", { description: e?.response?.data?.detail || e.message });
    } finally {
      setBusyId(null);
    }
  }

  async function startConsult(reg) {
    setBusyId(reg.id);
    try {
      const r = await opdStartConsultation(reg.id);
      toast.success(`Started consultation for ${reg.name}`);
      nav(`/sessions/${r.session_id}/live`);
    } catch (e) {
      toast.error("Could not start consultation", { description: e?.response?.data?.detail || e.message });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="max-w-[1400px] mx-auto px-6 py-8">
      {/* Monitor strip */}
      <div className="flex items-center gap-3 mb-6 text-[hsl(163_38%_18%)]">
        <LiveDot color="hsl(10 60% 55%)" size={7} />
        <span className="text-[10px] font-mono-clin uppercase tracking-[0.22em] text-muted-foreground">
          reception monitor · live
        </span>
        <div className="flex-1 opacity-80"><ECGLine height={22} strokeWidth={1.4} opacity={0.55} /></div>
        <span className="text-[10px] font-mono-clin text-muted-foreground">
          {new Date().toLocaleDateString(undefined, { weekday: "short", day: "2-digit", month: "short" })}
        </span>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
        <div>
          <div className="inline-flex items-center gap-2 text-[11px] font-mono-clin uppercase tracking-widest border border-border rounded-full px-3 py-1 text-muted-foreground mb-3">
            <Users className="w-3 h-3" /> OPD live queue
          </div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">Reception Queue</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Every kiosk registration lands here. Click <b>Start</b> to open a live transcription session for that patient.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-muted-foreground" />
          <Select value={dept} onValueChange={setDept}>
            <SelectTrigger className="w-[180px] h-9" data-testid={OPD_TIDS.filterDept}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All departments</SelectItem>
              {DEPARTMENTS.map(d => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-[160px] h-9" data-testid={OPD_TIDS.filterStatus}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {Object.keys(STATUS_LABEL).map(s => (
                <SelectItem key={s} value={s}>{STATUS_LABEL[s].text}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={load} data-testid={OPD_TIDS.refreshBtn}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      </div>

      {/* Stats — vitals-style tiles */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <VitalStat icon={Clock}       tone="amber" label="Waiting"     value={stats.waiting || 0}         unit="patients" live data-testid={OPD_TIDS.statsWaiting} />
        <VitalStat icon={PhoneCall}   tone="mint"  label="In consult"  value={stats["in-consult"] || 0}   unit="active"   live data-testid={OPD_TIDS.statsInConsult} />
        <VitalStat icon={CheckCircle2} tone="mint" label="Done today"  value={stats.done || 0}            unit="patients"      data-testid={OPD_TIDS.statsDone} />
        <VitalStat icon={Users}       tone="slate" label="Total today" value={stats.total || 0}           unit="registered" />
      </div>

      {/* Table */}
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <Table data-testid={OPD_TIDS.queueTable}>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[110px]">Token</TableHead>
              <TableHead>Patient</TableHead>
              <TableHead className="hidden md:table-cell">Complaint</TableHead>
              <TableHead className="hidden lg:table-cell">Dept</TableHead>
              <TableHead className="hidden md:table-cell">Verified</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 && !loading && (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-12 text-muted-foreground text-sm">
                  No patients in queue for today's filter. Kiosk registrations will appear here in real time.
                </TableCell>
              </TableRow>
            )}
            {items.map(reg => {
              const label = STATUS_LABEL[reg.status] || { text: reg.status, tone: "bg-slate-100 text-slate-700 border-slate-200" };
              return (
                <TableRow key={reg.id} data-testid={OPD_TIDS.queueRow}>
                  <TableCell className="font-mono-clin font-bold text-[hsl(163_38%_18%)]">
                    {reg.token_display}
                  </TableCell>
                  <TableCell>
                    <div className="font-semibold">{reg.name}</div>
                    <div className="text-xs text-muted-foreground">{reg.phone}</div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell max-w-[280px] truncate text-sm text-muted-foreground">
                    {reg.complaint}
                  </TableCell>
                  <TableCell className="hidden lg:table-cell text-xs uppercase tracking-wider text-muted-foreground">
                    {reg.department}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <div className="flex flex-col gap-0.5 text-[10px]">
                      <span className={reg.phone_verified ? "text-emerald-700" : "text-red-700"}>
                        Phone {reg.phone_verified ? "✓" : "✗"}
                      </span>
                      <span className={reg.id_valid ? "text-emerald-700" : "text-red-700"}>
                        ID {reg.id_valid ? "✓" : "✗"} ({reg.id_type} · {reg.id_last4})
                      </span>
                      <span className={reg.liveness_passed ? "text-emerald-700" : "text-amber-700"}>
                        Liveness {reg.liveness_passed ? "✓" : "—"}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={`border ${label.tone}`}>{label.text}</Badge>
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <div className="inline-flex gap-1">
                      {reg.status === "waiting" && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            className="rounded-full h-8"
                            disabled={busyId === reg.id}
                            onClick={() => updateStatus(reg, "called")}
                            data-testid={OPD_TIDS.callBtn}
                          >
                            <PhoneCall className="w-3.5 h-3.5" /> Call
                          </Button>
                          <Button
                            size="sm"
                            className="rounded-full h-8"
                            disabled={busyId === reg.id}
                            onClick={() => startConsult(reg)}
                            data-testid={OPD_TIDS.startBtn}
                          >
                            <Play className="w-3.5 h-3.5" /> Start
                          </Button>
                        </>
                      )}
                      {reg.status === "called" && (
                        <Button
                          size="sm"
                          className="rounded-full h-8"
                          disabled={busyId === reg.id}
                          onClick={() => startConsult(reg)}
                          data-testid={OPD_TIDS.startBtn}
                        >
                          <Play className="w-3.5 h-3.5" /> Start
                        </Button>
                      )}
                      {reg.status === "in-consult" && reg.session_id && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full h-8"
                          onClick={() => nav(`/sessions/${reg.session_id}/live`)}
                        >
                          Open session
                        </Button>
                      )}
                      {(reg.status === "waiting" || reg.status === "called") && (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="rounded-full h-8"
                            disabled={busyId === reg.id}
                            onClick={() => updateStatus(reg, "skipped")}
                            data-testid={OPD_TIDS.skipBtn}
                          >
                            <XCircle className="w-3.5 h-3.5" /> Skip
                          </Button>
                        </>
                      )}
                      {reg.status === "in-consult" && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full h-8"
                          disabled={busyId === reg.id}
                          onClick={() => updateStatus(reg, "done")}
                          data-testid={OPD_TIDS.doneBtn}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Done
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function StatCard({ label, n, icon: Icon, tid }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 flex items-center gap-3" data-testid={tid}>
      <div className="w-10 h-10 rounded-md bg-[hsl(163_30%_92%)] flex items-center justify-center">
        <Icon className="w-4 h-4 text-[hsl(163_38%_18%)]" />
      </div>
      <div>
        <div className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground">
          {label}
        </div>
        <div className="font-display text-2xl font-extrabold tracking-tight leading-none mt-0.5">
          {n}
        </div>
      </div>
    </div>
  );
}
