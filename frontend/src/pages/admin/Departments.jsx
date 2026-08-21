import { useEffect, useState } from "react";
import { Building2, Plus, Loader2, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { listDepartments, createDepartment, deleteDepartment, listStaff } from "@/lib/api";
import { ADMIN_TIDS } from "@/constants/admin";
import ECGLine from "@/components/decor/ECGLine";
import LiveDot from "@/components/decor/LiveDot";

export default function Departments() {
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({}); // dept_id -> staff count
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [d, s] = await Promise.all([listDepartments(), listStaff({ limit: 500 })]);
      setItems(d);
      const c = {};
      (s.items || []).forEach(st => {
        if (st.department_id) c[st.department_id] = (c[st.department_id] || 0) + 1;
      });
      setCounts(c);
    } catch (e) {
      toast.error("Could not load departments", { description: e?.response?.data?.detail || e.message });
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function create() {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await createDepartment({ name: name.trim() });
      toast.success(`Department "${name}" added`);
      setName(""); setOpen(false); load();
    } catch (e) {
      toast.error("Could not add", { description: e?.response?.data?.detail || e.message });
    } finally { setBusy(false); }
  }

  async function remove(dep) {
    if (!confirm(`Delete "${dep.name}"?`)) return;
    try {
      await deleteDepartment(dep.id);
      toast.success("Deleted");
      load();
    } catch (e) {
      toast.error("Could not delete", { description: e?.response?.data?.detail || e.message });
    }
  }

  return (
    <div className="max-w-[1200px] mx-auto px-6 py-8" data-testid={ADMIN_TIDS.deptListRoot}>
      <div className="flex items-center gap-3 mb-6 text-[hsl(163_38%_18%)]">
        <LiveDot color="hsl(10 60% 55%)" size={7} />
        <span className="text-[10px] font-mono-clin uppercase tracking-[0.22em] text-muted-foreground">
          admin console · departments
        </span>
        <div className="flex-1 opacity-80"><ECGLine height={22} strokeWidth={1.4} opacity={0.55} /></div>
        <span className="text-[10px] font-mono-clin text-muted-foreground">{items.length} departments</span>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight flex items-center gap-2">
            <Building2 className="w-6 h-6" /> Departments
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Where doctors work and where OPD tokens are routed. Deleting requires no staff be attached.
          </p>
        </div>
        <Button onClick={() => setOpen(true)} className="rounded-full" data-testid={ADMIN_TIDS.deptAddBtn}>
          <Plus className="w-4 h-4" /> Add Department
        </Button>
      </div>

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead className="font-mono-clin">Code</TableHead>
              <TableHead>Staff</TableHead>
              <TableHead className="text-right w-20">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && <TableRow><TableCell colSpan={4} className="text-center py-10"><Loader2 className="w-4 h-4 mx-auto animate-spin" /></TableCell></TableRow>}
            {!loading && items.length === 0 && (
              <TableRow><TableCell colSpan={4} className="text-center py-10 text-muted-foreground text-sm">No departments yet.</TableCell></TableRow>
            )}
            {items.map(d => (
              <TableRow key={d.id} data-testid={ADMIN_TIDS.deptRow}>
                <TableCell className="font-semibold">{d.name}</TableCell>
                <TableCell className="font-mono-clin text-xs text-muted-foreground uppercase">{d.code}</TableCell>
                <TableCell>
                  <div className="inline-flex items-center gap-1.5 text-sm">
                    <Users className="w-3.5 h-3.5 text-muted-foreground" />
                    {counts[d.id] || 0}
                  </div>
                </TableCell>
                <TableCell className="text-right">
                  <Button variant="ghost" size="sm" onClick={() => remove(d)}
                          className="text-red-700 hover:bg-red-50" title="Delete">
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-display text-xl">Add Department</DialogTitle>
            <DialogDescription>
              The code is auto-generated from the name (e.g. "Radiology" → <span className="font-mono-clin">radiology</span>).
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Oncology" autoFocus />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={create} disabled={busy || !name.trim()}>
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : "Add"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
