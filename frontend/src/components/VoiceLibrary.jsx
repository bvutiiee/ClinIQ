import { useEffect, useState } from "react";
import { Waves, Trash2, Library } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { deleteVoiceProfile, listVoiceProfiles } from "@/lib/api";
import { SESSION_TIDS } from "@/constants/testIds";

export default function VoiceLibrary({ refreshKey = 0 }) {
  const [items, setItems] = useState(null);

  async function load() {
    try {
      const r = await listVoiceProfiles();
      setItems(r);
    } catch {
      setItems([]);
    }
  }

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [refreshKey]);

  async function handleDelete(pid) {
    try {
      await deleteVoiceProfile(pid);
      setItems((prev) => (prev || []).filter((p) => p.id !== pid));
      toast.success("Voice profile removed");
    } catch (e) {
      toast.error("Delete failed", { description: e?.message });
    }
  }

  return (
    <div data-testid={SESSION_TIDS.voiceLibrary} className="rounded-xl border border-border bg-card">
      <div className="px-4 py-3 border-b border-border flex items-center gap-2">
        <Library className="w-4 h-4" />
        <span className="font-display font-bold text-sm">Voice Library</span>
        <span className="ml-auto text-[10px] font-mono-clin text-muted-foreground uppercase tracking-widest">
          {items?.length ?? 0} saved
        </span>
      </div>
      <div className="p-3 space-y-1.5">
        {items === null && (
          <div className="text-xs text-muted-foreground p-2">Loading…</div>
        )}
        {items && items.length === 0 && (
          <div className="text-xs text-muted-foreground p-3 leading-relaxed">
            No saved voices yet. Inside a consultation, click the <b>bookmark</b> icon
            next to a speaker to save their voice for future sessions.
          </div>
        )}
        {items && items.map((p) => (
          <div
            key={p.id}
            data-testid={SESSION_TIDS.voiceProfileRow}
            className="flex items-center gap-3 px-2 py-1.5 rounded-md hover:bg-[hsl(40_15%_94%)] transition-colors"
          >
            <span className="w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0"
                  style={{ background: "hsl(163 38% 18%)" }}>
              <Waves className="w-3 h-3 text-white" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold truncate">{p.label}</div>
              <div className="text-[10px] font-mono-clin text-muted-foreground truncate">
                {p.sample_count} samples · used {p.usage_count} time(s)
              </div>
            </div>
            <button
              onClick={() => handleDelete(p.id)}
              data-testid={SESSION_TIDS.voiceProfileDelete}
              className="text-muted-foreground hover:text-[hsl(10_65%_48%)] transition-colors p-1"
              title="Remove"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
