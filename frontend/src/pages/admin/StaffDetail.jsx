import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft, Edit, Trash2, Loader2, Mail, Phone, MapPin, Calendar, Users, Briefcase,
  Award, Heart, TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { getStaff, deleteStaff, listDepartments } from "@/lib/api";
import { ADMIN_TIDS, STATUSES } from "@/constants/admin";
import SchedulePills from "@/components/decor/SchedulePills";
import VitalStat from "@/components/decor/VitalStat";
import ECGLine from "@/components/decor/ECGLine";
import LiveDot from "@/components/decor/LiveDot";
import StaffFormDialog from "./StaffFormDialog";

export default function StaffDetail() {
  const { staffId } = useParams();
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [depts, setDepts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [r, d] = await Promise.all([getStaff(staffId), listDepartments()]);
      setData(r); setDepts(d);
    } catch (e) {
      toast.error("Could not load staff", { description: e?.response?.data?.detail || e.message });
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [staffId]);

  async function del() {
    try {
      await deleteStaff(staffId);
      toast.success("Staff deleted");
      nav("/admin/staff");
    } catch (e) {
      toast.error("Delete failed", { description: e?.response?.data?.detail || e.message });
    }
  }

  if (loading) return <div className="p-10 text-center text-muted-foreground"><Loader2 className="w-6 h-6 mx-auto animate-spin" /></div>;
  if (!data) return null;

  const s = data.staff, stats = data.stats || {};
  const st = STATUSES.find(x => x.value === s.status) || STATUSES[0];
  const tone = { emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
                 red: "bg-red-50 text-red-700 border-red-200",
                 slate: "bg-slate-50 text-slate-700 border-slate-200" }[st.tone];
  const deptName = depts.find(d => d.id === s.department_id)?.name;

  return (
    <div className="max-w-[1400px] mx-auto px-6 py-8" data-testid={ADMIN_TIDS.staffDetailRoot}>
      {/* Monitor strip */}
      <div className="flex items-center gap-3 mb-6 text-[hsl(163_38%_18%)]">
        <LiveDot color="hsl(10 60% 55%)" size={7} />
        <span className="text-[10px] font-mono-clin uppercase tracking-[0.22em] text-muted-foreground">
          staff profile · {s.role.replace("_", " ")}
        </span>
        <div className="flex-1 opacity-80"><ECGLine height={22} strokeWidth={1.4} opacity={0.55} /></div>
      </div>

      <div className="flex items-center justify-between mb-4">
        <Button variant="ghost" size="sm" onClick={() => nav("/admin/staff")}>
          <ArrowLeft className="w-4 h-4" /> Back to Staff List
        </Button>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditOpen(true)} data-testid={ADMIN_TIDS.staffDetailEdit}>
            <Edit className="w-3.5 h-3.5" /> Edit
          </Button>
          <Button variant="outline" size="sm" onClick={() => setDelOpen(true)}
                  className="text-red-700 border-red-200 hover:bg-red-50"
                  data-testid={ADMIN_TIDS.staffDetailDelete}>
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </Button>
        </div>
      </div>

      {/* Profile card */}
      <div className="rounded-2xl bg-gradient-to-br from-[hsl(163_30%_96%)] to-[hsl(163_30%_92%)] border border-[hsl(163_25%_84%)] p-6 mb-6">
        <div className="flex flex-wrap items-start gap-5">
          <Avatar url={s.avatar_url} name={s.name} size={96} />
          <div className="flex-1 min-w-[260px]">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-3xl font-extrabold tracking-tight">{s.name}</h1>
              <Badge variant="outline" className={`border ${tone}`}>{st.label}</Badge>
            </div>
            <div className="mt-1 text-sm text-muted-foreground">
              {s.specialty || s.role} {s.experience_years ? `· ${s.experience_years} yrs` : ""}
            </div>
            <div className="mt-4"><SchedulePills schedule={s.schedule} /></div>
          </div>
          <div className="grid sm:grid-cols-2 gap-x-8 gap-y-2 text-sm min-w-[280px]">
            <KV icon={Mail}     label="Email"     value={s.email} />
            <KV icon={Phone}    label="Phone"     value={s.phone} />
            {s.address && <KV icon={MapPin}    label="Address"   value={s.address} />}
            {s.dob     && <KV icon={Calendar}  label="DOB"       value={s.dob} />}
            {deptName  && <KV icon={Briefcase} label="Dept"      value={deptName} />}
            {s.registered_date && (
              <KV icon={Award} label="Joined"
                  value={new Date(s.registered_date).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" })} />
            )}
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <VitalStat icon={Users}      tone="mint"  label="Total patients"  value={stats.total_patients ?? 0} unit="unique" />
        <VitalStat icon={Heart}      tone="coral" label="Consultations"   value={stats.sessions ?? 0}       unit="all time" live={s.status === "available"} />
        <VitalStat icon={Briefcase}  tone="amber" label="Prescriptions"   value={stats.prescriptions ?? 0}  unit="issued" />
        <VitalStat icon={TrendingUp} tone="slate" label="Experience"      value={s.experience_years || 0}   unit="years" />
      </div>

      {/* Service Distribution — simple stacked bar rendered inline */}
      <div className="rounded-xl border border-border bg-card p-5 mb-6">
        <div className="flex items-baseline justify-between mb-4">
          <div>
            <div className="text-[10px] font-mono-clin uppercase tracking-[0.22em] text-muted-foreground">Service distribution</div>
            <div className="font-display font-bold text-lg mt-0.5">Last 6 months</div>
          </div>
        </div>
        <ServiceDistribution rows={stats.service_distribution || []} />
      </div>

      <StaffFormDialog
        open={editOpen} onOpenChange={setEditOpen}
        depts={depts} initial={s}
        onSaved={() => { setEditOpen(false); load(); }}
      />

      <AlertDialog open={delOpen} onOpenChange={setDelOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this staff record?</AlertDialogTitle>
            <AlertDialogDescription>
              Removes the staff record and revokes their access on next login. Historical sessions and prescriptions stay intact.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={del} className="bg-red-600 hover:bg-red-700">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function KV({ icon: Icon, label, value }) {
  if (!value) return null;
  return (
    <div className="flex items-start gap-2">
      <Icon className="w-3.5 h-3.5 text-[hsl(163_38%_18%)] mt-1 shrink-0" />
      <div className="min-w-0">
        <div className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground">{label}</div>
        <div className="font-medium truncate">{value}</div>
      </div>
    </div>
  );
}

function Avatar({ url, name, size = 96 }) {
  if (url) return <img src={url} alt={name} style={{ width: size, height: size }} className="rounded-full object-cover shrink-0 border-2 border-white shadow" />;
  const initial = (name || "?").trim().charAt(0).toUpperCase();
  return (
    <div
      style={{ width: size, height: size, background: "hsl(163 38% 18%)", color: "#fff", fontSize: size * 0.4 }}
      className="rounded-full flex items-center justify-center font-extrabold shrink-0 border-2 border-white shadow"
    >{initial}</div>
  );
}

function ServiceDistribution({ rows }) {
  if (!rows || rows.length === 0) {
    return <div className="py-10 text-center text-muted-foreground text-sm">No service data yet — this staff hasn't recorded consultations linked to their account.</div>;
  }
  const buckets = [
    { key: "consultation", label: "Consultations", color: "hsl(163 38% 25%)" },
    { key: "diagnostic",   label: "Diagnostic",    color: "hsl(163 45% 45%)" },
    { key: "treatment",    label: "Treatment",     color: "hsl(163 55% 65%)" },
    { key: "follow_up",    label: "Follow-up",     color: "hsl(50 85% 55%)" },
  ];
  const max = Math.max(1, ...rows.map(r => buckets.reduce((a, b) => a + (r[b.key] || 0), 0)));
  return (
    <div>
      <div className="flex items-end gap-3 h-56">
        {rows.map(r => {
          const total = buckets.reduce((a, b) => a + (r[b.key] || 0), 0);
          return (
            <div key={r.month} className="flex-1 flex flex-col items-center gap-1.5 min-w-[40px]">
              <div className="text-[10px] font-mono-clin text-muted-foreground">{total}</div>
              <div className="w-full rounded-md overflow-hidden flex flex-col-reverse" style={{ height: `${(total / max) * 100}%`, minHeight: 8 }}>
                {buckets.map(b => {
                  const n = r[b.key] || 0;
                  if (n === 0) return null;
                  return <div key={b.key} style={{ height: `${(n / total) * 100}%`, background: b.color }} title={`${b.label}: ${n}`} />;
                })}
              </div>
              <div className="text-[10px] font-mono-clin text-muted-foreground">{r.month.slice(-2)}</div>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-4 mt-4 text-xs">
        {buckets.map(b => (
          <div key={b.key} className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ background: b.color }} />
            <span className="text-muted-foreground">{b.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
