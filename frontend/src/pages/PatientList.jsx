import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Users2, ChevronRight, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { listPatients } from "@/lib/api";
import { SESSION_TIDS } from "@/constants/testIds";

export default function PatientList() {
  const [items, setItems] = useState(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    listPatients().then(setItems).catch(() => setItems([]));
  }, []);
  const filtered = (items || []).filter((p) => {
    if (!q.trim()) return true;
    const s = q.trim().toLowerCase();
    return (p.patient_name || "").toLowerCase().includes(s) ||
           (p.patient_key || "").toLowerCase().includes(s);
  });
  return (
    <div className="max-w-[1400px] mx-auto px-6 py-10">
      <div className="flex items-baseline justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">Patient Timelines</h1>
          <p className="text-sm text-muted-foreground mt-1">
            One row per patient, aggregating all their consultations, symptoms, and prescriptions.
          </p>
        </div>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search patients…"
            className="pl-8 w-64 h-9"
          />
        </div>
      </div>
      <div className="mt-8 rounded-xl border border-border bg-card overflow-hidden">
        {items === null && (
          <div className="p-6 text-sm text-muted-foreground">Loading…</div>
        )}
        {items && filtered.length === 0 && (
          <div className="p-10 text-center">
            <Users2 className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
            <div className="font-display text-lg">No patients yet</div>
            <div className="text-sm text-muted-foreground mt-1">
              Create a consultation with a patient name and it will appear here.
            </div>
          </div>
        )}
        {items && filtered.map((p) => (
          <Link
            key={p.patient_key}
            to={`/patients/${p.patient_key}`}
            data-testid={SESSION_TIDS.patientRow}
            className="flex items-center gap-4 px-5 py-4 border-b last:border-b-0 border-border hover:bg-[hsl(40_15%_94%)] transition-colors"
          >
            <div className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm"
                 style={{ background: "hsl(163 38% 18%)", color: "white" }}>
              {(p.patient_name || "?").slice(0, 1).toUpperCase()}
            </div>
            <div className="flex-1">
              <div className="font-display font-bold text-sm">
                {p.patient_name}
                <span className="ml-2 text-[11px] font-mono-clin text-muted-foreground uppercase">
                  PID-{(p.patient_key || "").toUpperCase().slice(0, 10)}
                </span>
              </div>
              <div className="text-[11px] font-mono-clin text-muted-foreground mt-0.5">
                {p.visit_count} visit(s) · last {p.last_visit_at ? new Date(p.last_visit_at).toLocaleDateString() : "—"}
                {p.latest_diagnosis && <> · {p.latest_diagnosis}</>}
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground" />
          </Link>
        ))}
      </div>
    </div>
  );
}
