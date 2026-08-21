import { useEffect, useState } from "react";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { createStaff, updateStaff } from "@/lib/api";
import { ADMIN_TIDS, ROLES, STATUSES } from "@/constants/admin";

const EMPTY = {
  name: "", email: "", role: "doctor", specialty: "", department_id: "",
  phone: "", experience_years: "", status: "available",
};

export default function StaffFormDialog({ open, onOpenChange, depts, initial, onSaved }) {
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const isEdit = !!initial?.id;

  useEffect(() => {
    if (open) {
      if (initial) {
        setForm({
          name: initial.name || "",
          email: initial.email || "",
          role: initial.role || "doctor",
          specialty: initial.specialty || "",
          department_id: initial.department_id || "",
          phone: initial.phone || "",
          experience_years: initial.experience_years || "",
          status: initial.status || "available",
        });
      } else {
        setForm(EMPTY);
      }
    }
  }, [open, initial]);

  function set(k, v) { setForm(f => ({ ...f, [k]: v })); }

  async function submit() {
    if (!form.name.trim() || !form.email.trim()) {
      toast.error("Name and email are required"); return;
    }
    setBusy(true);
    const body = {
      name: form.name.trim(),
      email: form.email.trim().toLowerCase(),
      role: form.role,
      specialty: form.specialty.trim() || undefined,
      department_id: form.department_id || undefined,
      phone: form.phone.trim() || undefined,
      experience_years: form.experience_years ? Number(form.experience_years) : undefined,
      status: form.status,
    };
    // Don't send email on edit (it's not editable in this simple form)
    if (isEdit) delete body.email;
    try {
      if (isEdit) {
        await updateStaff(initial.id, body);
        toast.success(`Updated ${form.name}`);
      } else {
        await createStaff(body);
        toast.success(`Added ${form.name}`);
      }
      onSaved?.();
    } catch (e) {
      toast.error(isEdit ? "Update failed" : "Add failed", {
        description: e?.response?.data?.detail || e.message,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid={ADMIN_TIDS.staffDialog}>
        <DialogHeader>
          <DialogTitle className="font-display text-xl">
            {isEdit ? "Edit staff" : "Add staff member"}
          </DialogTitle>
          <DialogDescription>
            Staff receive their access role automatically on their next Google sign-in. Email must match their Google login.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 py-2">
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Full name" required>
              <Input value={form.name} onChange={e => set("name", e.target.value)}
                     data-testid={ADMIN_TIDS.staffFormName} placeholder="Dr. David Wilson" autoFocus />
            </Field>
            <Field label="Email" required>
              <Input value={form.email} onChange={e => set("email", e.target.value)}
                     data-testid={ADMIN_TIDS.staffFormEmail} type="email"
                     placeholder="d.wilson@clinic.com" disabled={isEdit} />
            </Field>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Role" required>
              <Select value={form.role} onValueChange={v => set("role", v)}>
                <SelectTrigger data-testid={ADMIN_TIDS.staffFormRole}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ROLES.map(r => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Specialty">
              <Input value={form.specialty} onChange={e => set("specialty", e.target.value)}
                     data-testid={ADMIN_TIDS.staffFormSpec} placeholder="Cardiology" />
            </Field>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Department">
              <Select value={form.department_id || "none"} onValueChange={v => set("department_id", v === "none" ? "" : v)}>
                <SelectTrigger data-testid={ADMIN_TIDS.staffFormDept}><SelectValue placeholder="Choose…" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">— none —</SelectItem>
                  {(depts || []).map(d => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Status">
              <Select value={form.status} onValueChange={v => set("status", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STATUSES.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Phone">
              <Input value={form.phone} onChange={e => set("phone", e.target.value)}
                     data-testid={ADMIN_TIDS.staffFormPhone} placeholder="+1 555-1234" />
            </Field>
            <Field label="Years of experience">
              <Input type="number" value={form.experience_years} min={0} max={70}
                     onChange={e => set("experience_years", e.target.value)}
                     data-testid={ADMIN_TIDS.staffFormExp} placeholder="15" />
            </Field>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button onClick={submit} disabled={busy} data-testid={ADMIN_TIDS.staffFormSubmit} className="rounded-full">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Save className="w-4 h-4" /> {isEdit ? "Save changes" : "Add staff"}</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, required, children }) {
  return (
    <div className="grid gap-1.5">
      <Label className="text-sm">{label}{required && <span className="text-red-600 ml-0.5">*</span>}</Label>
      {children}
    </div>
  );
}
