import { useEffect, useState } from "react";
import { UserRound, LogOut, Pencil, Check, LogIn } from "lucide-react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  clearIdentity, getIdentity, setIdentity, slugifyDoctorId,
} from "@/lib/doctorIdentity";
import { useAuth } from "@/contexts/AuthContext";

export const DOCTOR_TIDS = {
  chip: "doctor-chip",
  dialog: "doctor-dialog",
  nameInput: "doctor-name-input",
  saveBtn: "doctor-save-btn",
  clearBtn: "doctor-clear-btn",
  signInBtn: "doctor-signin-btn",
  signOutBtn: "doctor-signout-btn",
};

/**
 * Sidebar chip:
 *  - Authenticated → shows the Google user, "Sign out" action, no manual edit
 *  - Unauthenticated → local-only identity (localStorage) with a dialog
 *    and a "Sign in with Google" CTA that goes to /login.
 */
export default function DoctorIdentityChip() {
  const { user, signOut, loading } = useAuth();
  const [localMe, setLocalMe] = useState(getIdentity());
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(localMe?.name || "");
  const nav = useNavigate();

  useEffect(() => {
    const on = () => setLocalMe(getIdentity());
    window.addEventListener("cliniq:identity-changed", on);
    return () => window.removeEventListener("cliniq:identity-changed", on);
  }, []);
  useEffect(() => { if (open) setName(localMe?.name || ""); }, [open, localMe]);

  function handleSave() {
    const n = name.trim();
    if (!n) { toast.error("Doctor name required"); return; }
    const id = `doc_${slugifyDoctorId(n) || "user"}`;
    setIdentity(id, n);
    toast.success(`Signed in as ${n}`, { description: `Patients & prescriptions will scope to ${id}.` });
    setOpen(false);
  }

  function handleClear() {
    clearIdentity();
    toast("Doctor identity cleared", { description: "All patients & prescriptions are visible again." });
    setOpen(false);
  }

  // ── Authenticated view ──
  if (user) {
    const initial = (user.name || user.email || "?").slice(0, 1).toUpperCase();
    return (
      <div className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md" data-testid={DOCTOR_TIDS.chip}>
        {user.picture ? (
          <img src={user.picture} alt="" className="w-8 h-8 rounded-full flex-shrink-0" />
        ) : (
          <span className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
                style={{ background: "hsl(163 38% 18%)", color: "white" }}>
            {initial}
          </span>
        )}
        <div className="flex-1 min-w-0">
          <div className="text-xs font-semibold truncate">{user.name || "Signed in"}</div>
          <div className="text-[10px] font-mono-clin text-muted-foreground truncate">{user.email}</div>
        </div>
        <button
          onClick={async () => { await signOut(); toast("Signed out"); nav("/login"); }}
          data-testid={DOCTOR_TIDS.signOutBtn}
          className="text-muted-foreground hover:text-[hsl(10_65%_48%)] transition-colors p-1"
          title="Sign out"
        >
          <LogOut className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  // ── Unauthenticated view (local identity + Sign in CTA) ──
  return (
    <>
      <div className="space-y-1.5" data-testid={DOCTOR_TIDS.chip}>
        <button
          onClick={() => setOpen(true)}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md hover:bg-[hsl(40_15%_94%)] transition-colors group"
          title="Local identity (auth-ready foundation)"
        >
          <span className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
                style={{ background: localMe?.id ? "hsl(163 38% 18%)" : "hsl(40 15% 88%)",
                         color: localMe?.id ? "white" : "hsl(163 20% 40%)" }}>
            {localMe?.name ? localMe.name.slice(0, 1).toUpperCase() : <UserRound className="w-3.5 h-3.5" />}
          </span>
          <div className="flex-1 min-w-0 text-left">
            <div className="text-xs font-semibold truncate">
              {localMe?.name || "Not signed in"}
            </div>
            <div className="text-[10px] font-mono-clin text-muted-foreground truncate">
              {localMe?.id || (loading ? "…" : "Tap to set identity")}
            </div>
          </div>
          <Pencil className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
        </button>
        <Button
          variant="outline"
          size="sm"
          className="w-full h-8 text-xs rounded-full"
          onClick={() => nav("/login")}
          data-testid={DOCTOR_TIDS.signInBtn}
        >
          <LogIn className="w-3.5 h-3.5" /> Sign in with Google
        </Button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid={DOCTOR_TIDS.dialog}>
          <DialogHeader>
            <DialogTitle className="font-display text-xl">Local doctor identity</DialogTitle>
            <DialogDescription>
              A per-browser identity that scopes patients, sessions and prescriptions to
              you. For a real account, use <b>Sign in with Google</b> instead.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-1.5">
              <Label htmlFor="doctor-name">Your name</Label>
              <Input
                id="doctor-name"
                data-testid={DOCTOR_TIDS.nameInput}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Dr. Ramesh Iyer"
                autoFocus
                onKeyDown={(e) => e.key === "Enter" && handleSave()}
              />
              {name.trim() && (
                <div className="text-[11px] font-mono-clin text-muted-foreground">
                  ID will be <b>doc_{slugifyDoctorId(name.trim()) || "user"}</b>
                </div>
              )}
            </div>
          </div>
          <DialogFooter className="gap-2">
            {localMe?.id && (
              <Button
                variant="ghost"
                onClick={handleClear}
                data-testid={DOCTOR_TIDS.clearBtn}
                className="rounded-full text-muted-foreground"
              >
                <LogOut className="w-3.5 h-3.5" /> Clear
              </Button>
            )}
            <Button onClick={handleSave} data-testid={DOCTOR_TIDS.saveBtn} className="rounded-full">
              <Check className="w-4 h-4" /> {localMe?.id ? "Update" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
