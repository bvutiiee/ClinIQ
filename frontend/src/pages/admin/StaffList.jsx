import { useEffect, useMemo, useState } from "react";
import { useState as useReactState } from "react";
import { Loader2, Plus, Search, Filter, UserCog } from "lucide-react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { listStaff, listDepartments, createStaff } from "@/lib/api";
import { ADMIN_TIDS, ROLES, STATUSES } from "@/constants/admin";
import SchedulePills from "@/components/decor/SchedulePills";
import ECGLine from "@/components/decor/ECGLine";
import LiveDot from "@/components/decor/LiveDot";
import StaffFormDialog from "./StaffFormDialog";

export default function StaffList() {
  const nav = useNavigate();
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [depts, setDepts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [role, setRole] = useState("all");
  const [deptId, setDeptId] = useState("all");
  const [openAdd, setOpenAdd] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const params = { limit: 100 };
      if (q) params.q = q;
      if (role !== "all") params.role = role;
      if (deptId !== "all") params.department_id = deptId;
      const r = await listStaff(params);
      setItems(r.items || []);
      setTotal(r.total || 0);
    } catch (e) {
      toast.error("Could not load staff", { description: e?.response?.data?.detail || e.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    listDepartments().then(setDepts).catch(() => {});
  }, []);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [q, role, deptId]);

  const deptById = useMemo(() => Object.fromEntries(depts.map(d => [d.id, d.name])), [depts]);

  return (
    <div className="max-w-[1400px] mx-auto px-6 py-8" data-testid={ADMIN_TIDS.staffListRoot}>
      {/* Monitor strip */}
      <div className="flex items-center gap-3 mb-6 text-[hsl(163_38%_18%)]">
        <LiveDot color="hsl(10 60% 55%)" size={7} />
        <span className="text-[10px] font-mono-clin uppercase tracking-[0.22em] text-muted-foreground">
          admin console · staff directory
        </span>
        <div className="flex-1 opacity-80"><ECGLine height={22} strokeWidth={1.4} opacity={0.55} /></div>
        <span className="text-[10px] font-mono-clin text-muted-foreground">{total} on file</span>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight flex items-center gap-2">
            <UserCog className="w-6 h-6" /> Staff List
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Doctors, nurses, receptionists and admins. Add here — they inherit the correct access on first Google login.
          </p>
        </div>
        <Button onClick={() => setOpenAdd(true)} className="rounded-full" data-testid={ADMIN_TIDS.staffAddBtn}>
          <Plus className="w-4 h-4" /> Add Staff
        </Button>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-border bg-card p-3 mb-3 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search by name / email / specialty…"
            className="pl-9 h-9"
            data-testid={ADMIN_TIDS.staffSearch}
          />
        </div>
        <Filter className="w-4 h-4 text-muted-foreground" />
        <Select value={role} onValueChange={setRole}>
          <SelectTrigger className="w-[140px] h-9" data-testid={ADMIN_TIDS.staffFilterRole}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All roles</SelectItem>
            {ROLES.map(r => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={deptId} onValueChange={setDeptId}>
          <SelectTrigger className="w-[180px] h-9" data-testid={ADMIN_TIDS.staffFilterDept}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All departments</SelectItem>
            {depts.map(d => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-14 text-center">#</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Role</TableHead>
              <TableHead className="hidden md:table-cell">Specialty</TableHead>
              <TableHead className="hidden lg:table-cell">Contact</TableHead>
              <TableHead>Schedule</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && (
              <TableRow><TableCell colSpan={7} className="text-center py-10 text-muted-foreground">
                <Loader2 className="w-4 h-4 mx-auto animate-spin" />
              </TableCell></TableRow>
            )}
            {!loading && items.length === 0 && (
              <TableRow><TableCell colSpan={7} className="text-center py-10 text-muted-foreground text-sm">
                No staff matches those filters.
              </TableCell></TableRow>
            )}
            {items.map((s, i) => {
              const st = STATUSES.find(x => x.value === s.status) || STATUSES[0];
              const tone = {
                emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
                red:     "bg-red-50 text-red-700 border-red-200",
                slate:   "bg-slate-50 text-slate-700 border-slate-200",
              }[st.tone];
              return (
                <TableRow
                  key={s.id}
                  data-testid={ADMIN_TIDS.staffRow}
                  className="cursor-pointer hover:bg-[hsl(40_15%_97%)]"
                  onClick={() => nav(`/admin/staff/${s.id}`)}
                >
                  <TableCell className="text-center text-xs font-mono-clin text-muted-foreground">
                    {String(i + 1).padStart(3, "0")}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2.5">
                      <Avatar url={s.avatar_url} name={s.name} />
                      <div className="min-w-0">
                        <div className="font-semibold text-sm truncate">{s.name}</div>
                        <div className="text-xs text-muted-foreground truncate">{s.email}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="capitalize text-sm">{s.role.replace("_", " ")}</TableCell>
                  <TableCell className="hidden md:table-cell text-sm text-muted-foreground">{s.specialty || "—"}</TableCell>
                  <TableCell className="hidden lg:table-cell">
                    <div className="text-xs">
                      {s.phone && <div>{s.phone}</div>}
                      <div className="text-muted-foreground">{deptById[s.department_id] || ""}</div>
                    </div>
                  </TableCell>
                  <TableCell><SchedulePills schedule={s.schedule} size={20} /></TableCell>
                  <TableCell>
                    <Badge variant="outline" className={`border ${tone}`}>{st.label}</Badge>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <StaffFormDialog
        open={openAdd}
        onOpenChange={setOpenAdd}
        depts={depts}
        onSaved={() => { setOpenAdd(false); load(); }}
      />
    </div>
  );
}

function Avatar({ url, name }) {
  if (url) return <img src={url} alt={name} className="w-9 h-9 rounded-full object-cover shrink-0" />;
  const initial = (name || "?").trim().charAt(0).toUpperCase();
  return (
    <div className="w-9 h-9 rounded-full bg-[hsl(163_30%_92%)] text-[hsl(163_38%_18%)] flex items-center justify-center font-semibold text-sm shrink-0">
      {initial}
    </div>
  );
}
