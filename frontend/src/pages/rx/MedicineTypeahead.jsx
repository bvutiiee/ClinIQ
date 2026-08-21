/**
 * MedicineTypeahead — fast (<200ms) medicine search with contextual ranking.
 * Verified medicine identity from /api/medicines/search (never LLM-invented).
 */
import { useEffect, useRef, useState } from "react";
import { Search, Sparkles, Pill } from "lucide-react";
import { Input } from "@/components/ui/input";
import { searchMedicines } from "@/lib/api";

export default function MedicineTypeahead({ sessionId, onSelect }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const timerRef = useRef(null);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!q || q.trim().length < 1) {
      setItems([]);
      return;
    }
    // 120ms debounce — feels instantaneous
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await searchMedicines(q.trim(), sessionId, 10);
        setItems(res.items || []);
        setOpen(true);
      } catch (e) {
        setItems([]);
      } finally {
        setLoading(false);
      }
    }, 120);
    return () => clearTimeout(timerRef.current);
  }, [q, sessionId]);

  // click outside → close
  useEffect(() => {
    function onClick(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  function pick(m) {
    onSelect?.(m);
    setQ("");
    setItems([]);
    setOpen(false);
  }

  return (
    <div className="relative" ref={wrapRef}>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          data-testid="rx-med-typeahead-input"
          placeholder="Type medicine name (e.g. Paracetamol, Sila...)"
          className="pl-9 h-11"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => q && setOpen(true)}
        />
        {loading ? (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
            searching…
          </span>
        ) : null}
      </div>

      {open && items.length > 0 ? (
        <div
          className="absolute z-30 mt-1 w-full rounded-md border border-border bg-popover shadow-lg max-h-80 overflow-y-auto"
          data-testid="rx-med-typeahead-results"
        >
          {items.map((m) => (
            <button
              key={`${m.id}-${m.brand || "gen"}`}
              type="button"
              onClick={() => pick(m)}
              className="w-full text-left px-3 py-2 hover:bg-secondary flex items-start gap-2 border-b border-border last:border-b-0"
              data-testid={`rx-med-result-${m.id}`}
            >
              <Pill className="h-4 w-4 mt-0.5 shrink-0 text-primary" />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium truncate">{m.display}</div>
                <div className="text-xs text-muted-foreground flex flex-wrap gap-x-2 mt-0.5">
                  {m.common_indications?.slice(0, 3).map((ci, i) => (
                    <span key={i}>· {ci}</span>
                  ))}
                </div>
                {m.ai_rank_reason ? (
                  <div className="text-xs text-primary mt-1 flex items-center gap-1">
                    <Sparkles className="h-3 w-3" />
                    <span className="italic">{m.ai_rank_reason}</span>
                  </div>
                ) : null}
              </div>
            </button>
          ))}
          <div className="px-3 py-1.5 text-[10px] text-muted-foreground border-t border-border bg-muted/40">
            Contextual suggestion · Verified formulary · You choose the medicine
          </div>
        </div>
      ) : null}
      {open && !loading && q && items.length === 0 ? (
        <div className="absolute z-30 mt-1 w-full rounded-md border border-border bg-popover px-3 py-3 shadow-lg text-sm text-muted-foreground">
          No matches. You can still add a custom medicine below.
        </div>
      ) : null}
    </div>
  );
}
