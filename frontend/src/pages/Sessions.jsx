import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { listSessions } from "@/lib/api";
import { SESSION_TIDS } from "@/constants/testIds";
import { ChevronRight, FileText, Mic } from "lucide-react";
import { Button } from "@/components/ui/button";
import VoiceLibrary from "@/components/VoiceLibrary";

export default function Sessions() {
  const [items, setItems] = useState(null);
  useEffect(() => {
    listSessions().then(setItems).catch(() => setItems([]));
  }, []);
  return (
    <div className="max-w-[1400px] mx-auto px-6 py-10">
      <div className="flex items-baseline justify-between">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">Consultations</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Every session keeps its own voice profile store. Saved voices live in your Voice Library and can seed future sessions.
          </p>
        </div>
        <Link to="/">
          <Button className="rounded-full" size="sm">
            <Mic className="w-4 h-4" /> New
          </Button>
        </Link>
      </div>
      <div className="mt-8 grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          {items === null && (
            <div className="p-6 text-sm text-muted-foreground">Loading…</div>
          )}
          {items && items.length === 0 && (
            <div className="p-10 text-center">
              <div className="font-display text-lg">No consultations yet</div>
              <div className="text-sm text-muted-foreground mt-1">
                Start your first session from the home page.
              </div>
            </div>
          )}
          {items && items.map((s) => (
            <Link
              key={s.id}
              to={s.status === "active" ? `/sessions/${s.id}/live` : `/sessions/${s.id}`}
              data-testid={SESSION_TIDS.sessionRow}
              className="flex items-center gap-4 px-5 py-4 border-b last:border-b-0 border-border hover:bg-[hsl(40_15%_94%)] transition-colors"
            >
              <div className={`w-2 h-2 rounded-full ${s.status === "active" ? "bg-[hsl(10_65%_48%)]" : "bg-[hsl(163_20%_60%)]"}`} />
              <div className="flex-1">
                <div className="font-display font-bold text-sm">
                  {s.title || "Consultation"}
                  {s.patient_name && (
                    <span className="ml-2 text-xs font-normal text-muted-foreground">· {s.patient_name}</span>
                  )}
                </div>
                <div className="text-[11px] font-mono-clin text-muted-foreground mt-0.5">
                  {new Date(s.created_at).toLocaleString()} · {s.segment_count || 0} segments · {(s.speakers || []).length} speaker(s)
                </div>
              </div>
              <span className="text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground">
                {s.status}
              </span>
              {s.status !== "active" && <FileText className="w-4 h-4 text-muted-foreground" />}
              <ChevronRight className="w-4 h-4 text-muted-foreground" />
            </Link>
          ))}
        </div>
        <VoiceLibrary />
      </div>
    </div>
  );
}
