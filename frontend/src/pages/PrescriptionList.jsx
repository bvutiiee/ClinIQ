import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Pill, ChevronRight, Printer, Trash2, Plus, Share2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import SharePatientLinkDialog from "@/components/SharePatientLinkDialog";
import { deletePrescription, listPrescriptions, prescriptionPdfUrl } from "@/lib/api";
import { SESSION_TIDS } from "@/constants/testIds";

export default function PrescriptionList() {
  const [items, setItems] = useState(null);
  const [confirmRx, setConfirmRx] = useState(null); // {id, label}
  const [deleting, setDeleting] = useState(false);

  async function load() {
    try { setItems(await listPrescriptions()); }
    catch { setItems([]); }
  }
  useEffect(() => { load(); }, []);

  async function confirmDelete() {
    if (!confirmRx?.id) return;
    setDeleting(true);
    try {
      await deletePrescription(confirmRx.id);
      setItems((prev) => (prev || []).filter((r) => r.id !== confirmRx.id));
      toast.success("Prescription deleted");
      setConfirmRx(null);
    } catch (err) {
      toast.error("Delete failed", { description: err?.message });
    } finally { setDeleting(false); }
  }

  return (
    <div className="max-w-[1400px] mx-auto px-6 py-10">
      <div className="flex items-baseline justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">Prescriptions</h1>
          <p className="text-sm text-muted-foreground mt-1">
            All prescriptions issued from consultations. Edit or print any as a signed PDF.
          </p>
        </div>
        <Link to="/prescriptions/new">
          <Button className="rounded-full" size="sm"><Plus className="w-4 h-4" /> New Prescription</Button>
        </Link>
      </div>
      <div className="mt-8 rounded-xl border border-border bg-card overflow-hidden">
        {items === null && <div className="p-6 text-sm text-muted-foreground">Loading…</div>}
        {items && items.length === 0 && (
          <div className="p-10 text-center">
            <Pill className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
            <div className="font-display text-lg">No prescriptions yet</div>
            <div className="text-sm text-muted-foreground mt-1">
              Draft one from a session's Clinical Actions Console, or create a fresh one.
            </div>
          </div>
        )}
        {items && items.map((r) => (
          <Link
            key={r.id}
            to={`/prescriptions/${r.id}/workspace`}
            data-testid={SESSION_TIDS.prescriptionRow}
            className="flex items-center gap-4 px-5 py-4 border-b last:border-b-0 border-border hover:bg-[hsl(40_15%_94%)] transition-colors"
          >
            <div className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0"
                 style={{ background: "hsl(10 45% 92%)", color: "hsl(10 55% 32%)" }}>
              <Pill className="w-4 h-4" />
            </div>
            <div className="flex-1">
              <div className="font-display font-bold text-sm flex items-center gap-2">
                {r.diagnosis || "Prescription"}
                <span className="text-[11px] font-normal text-muted-foreground">· {r.patient_name || "Unknown"}</span>
                {r.status ? (
                  <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    r.status === "CONFIRMED" ? "bg-emerald-600 text-white" :
                    r.status === "DOCTOR_EDITED" ? "bg-emerald-50 text-emerald-800" :
                    "bg-muted text-muted-foreground"
                  }`}>
                    {r.status.replace("_", " ")}
                  </span>
                ) : null}
              </div>
              <div className="text-[11px] font-mono-clin text-muted-foreground mt-0.5 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-primary" />
                <span>AI-assisted workspace</span>
                <span>·</span>
                <span>{new Date(r.created_at).toLocaleString()}</span>
                <span>·</span>
                <span>{(r.meds || []).length} med(s)</span>
                <span>·</span>
                <span>{r.doctor_name}</span>
              </div>
            </div>
            <button
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); window.open(`/prescriptions/${r.id}`, "_self"); }}
              className="text-muted-foreground hover:text-foreground transition-colors text-[10px] px-2 py-1 rounded border border-border"
              title="Open legacy editor"
              data-testid={`rx-legacy-${r.id}`}
            >Legacy</button>
            <button
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); window.open(prescriptionPdfUrl(r.id), "_blank"); }}
              className="text-muted-foreground hover:text-primary transition-colors p-1"
              title="Print / Download PDF"
            ><Printer className="w-4 h-4" /></button>
            <div onClick={(e) => { e.preventDefault(); e.stopPropagation(); }} className="inline-block">
              <SharePatientLinkDialog
                prescriptionId={r.id}
                patientId={r.patient_id}
                trigger={
                  <button
                    className="text-muted-foreground hover:text-primary transition-colors p-1"
                    title="Share with patient"
                    data-testid={`rx-share-${r.id}`}
                  ><Share2 className="w-3.5 h-3.5" /></button>
                }
              />
            </div>
            <button
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); setConfirmRx({ id: r.id, label: r.diagnosis || "Prescription" }); }}
              className="text-muted-foreground hover:text-[hsl(10_65%_48%)] transition-colors p-1"
              title="Delete"
            ><Trash2 className="w-3.5 h-3.5" /></button>
            <ChevronRight className="w-4 h-4 text-muted-foreground" />
          </Link>
        ))}
      </div>

      <AlertDialog open={!!confirmRx} onOpenChange={(v) => !v && setConfirmRx(null)}>
        <AlertDialogContent data-testid="delete-prescription-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this prescription?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmRx?.label && <><b>{confirmRx.label}</b> will be permanently removed. This cannot be undone.</>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="delete-prescription-cancel">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              disabled={deleting}
              data-testid="delete-prescription-confirm"
              className="bg-[hsl(10_65%_48%)] hover:bg-[hsl(10_65%_42%)] text-white"
            >
              {deleting ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
