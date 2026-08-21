import { useMemo, useState } from "react";
import { Pencil, Check, X, Users, Bookmark } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { speakerTheme } from "@/lib/speakerTheme";
import { renameSpeaker, saveVoiceProfile } from "@/lib/api";
import { SESSION_TIDS } from "@/constants/testIds";

export default function SpeakerRoster({ sessionId, speakers, onUpdate, onSaved }) {
  return (
    <div data-testid={SESSION_TIDS.speakerRoster} className="rounded-xl border border-border bg-card">
      <div className="px-4 py-3 border-b border-border flex items-center gap-2">
        <Users className="w-4 h-4" />
        <span className="font-display font-bold text-sm">Voice Profiles</span>
        <span className="ml-auto text-[10px] font-mono-clin text-muted-foreground uppercase tracking-widest">
          {speakers.length} detected
        </span>
      </div>
      <div className="p-3 space-y-2">
        {speakers.length === 0 && (
          <div className="text-xs text-muted-foreground p-2">
            Waiting for first voice…
          </div>
        )}
        {speakers.map((sp) => (
          <SpeakerCard
            key={sp.speaker_id}
            sessionId={sessionId}
            sp={sp}
            onUpdate={onUpdate}
            onSaved={onSaved}
          />
        ))}
      </div>
    </div>
  );
}

function SpeakerCard({ sessionId, sp, onUpdate, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(sp.label);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savedThisSession, setSavedThisSession] = useState(false);
  const theme = useMemo(() => speakerTheme(sp.speaker_id), [sp.speaker_id]);

  async function save() {
    const label = val.trim();
    if (!label) return;
    try {
      await renameSpeaker(sessionId, sp.speaker_id, label);
      onUpdate?.(sp.speaker_id, label);
      setEditing(false);
      toast.success(`Renamed to "${label}"`);
    } catch (e) {
      toast.error("Rename failed", { description: e?.message });
    }
  }

  async function saveVoice() {
    setSavingProfile(true);
    try {
      const r = await saveVoiceProfile(sessionId, sp.speaker_id, sp.label);
      setSavedThisSession(true);
      toast.success(`"${sp.label}" saved to Voice Library`, {
        description: `Future sessions can auto-recognize this voice.`,
      });
      onSaved?.(r);
    } catch (e) {
      toast.error("Save failed", { description: e?.response?.data?.detail || e?.message });
    } finally {
      setSavingProfile(false);
    }
  }

  const isLinked = !!sp.profile_id;

  return (
    <div
      data-testid={SESSION_TIDS.speakerChip}
      className="flex items-center gap-3 p-2 rounded-md border border-border"
      style={{ background: theme.soft }}
    >
      <div
        className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
        style={{ background: theme.ring, color: "hsl(40 20% 98%)" }}
      >
        {sp.label.slice(0, 1).toUpperCase()}
      </div>
      <div className="flex-1 min-w-0">
        {editing ? (
          <div className="flex items-center gap-1">
            <Input
              value={val}
              autoFocus
              data-testid={SESSION_TIDS.speakerRenameInput}
              onChange={(e) => setVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") save();
                if (e.key === "Escape") setEditing(false);
              }}
              className="h-7 text-sm"
            />
            <Button
              size="icon" variant="ghost" className="h-7 w-7"
              onClick={save} data-testid={SESSION_TIDS.speakerRenameSave}
            ><Check className="w-3.5 h-3.5" /></Button>
            <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setEditing(false)}>
              <X className="w-3.5 h-3.5" />
            </Button>
          </div>
        ) : (
          <>
            <div className="text-sm font-semibold truncate flex items-center gap-1.5" style={{ color: theme.text }}>
              {sp.label}
              {isLinked && (
                <span
                  title="Loaded from Voice Library"
                  className="inline-flex items-center text-[9px] font-mono-clin uppercase tracking-widest text-muted-foreground border border-border rounded-full px-1 py-[1px]"
                >
                  library
                </span>
              )}
            </div>
            <div className="text-[10px] font-mono-clin text-muted-foreground truncate">
              {sp.speaker_id} · {sp.sample_count} samples
            </div>
          </>
        )}
      </div>
      {!editing && (
        <>
          <button
            onClick={saveVoice}
            disabled={savingProfile || savedThisSession || isLinked}
            data-testid={SESSION_TIDS.saveVoiceBtn}
            className={`p-1 transition-colors ${savedThisSession || isLinked ? "text-[hsl(163_38%_18%)]" : "text-muted-foreground hover:text-primary"} disabled:opacity-70`}
            title={isLinked ? "Loaded from library" : savedThisSession ? "Saved" : "Save voice for future sessions"}
          >
            <Bookmark className={`w-3.5 h-3.5 ${savedThisSession || isLinked ? "fill-current" : ""}`} />
          </button>
          <button
            onClick={() => { setVal(sp.label); setEditing(true); }}
            className="text-muted-foreground hover:text-primary transition-colors p-1"
            title="Rename"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
        </>
      )}
    </div>
  );
}
