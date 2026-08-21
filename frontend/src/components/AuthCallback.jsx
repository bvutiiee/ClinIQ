import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { loginWithSessionId } from "@/lib/authClient";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";

export default function AuthCallback() {
  const nav = useNavigate();
  const { refresh } = useAuth();
  const done = useRef(false);

  useEffect(() => {
    if (done.current) return;
    done.current = true;
    // hash format: "#session_id=xxx&other=y"
    const hash = window.location.hash || "";
    const m = hash.match(/session_id=([^&]+)/);
    if (!m) {
      toast.error("Missing session_id");
      nav("/login", { replace: true });
      return;
    }
    const sid = decodeURIComponent(m[1]);
    (async () => {
      try {
        await loginWithSessionId(sid);
        await refresh();
        toast.success("Signed in");
        // Strip fragment + go home
        window.history.replaceState(null, "", "/");
        nav("/", { replace: true });
      } catch (e) {
        toast.error("Sign-in failed", { description: e?.response?.data?.detail || e?.message });
        nav("/login", { replace: true });
      }
    })();
  }, [nav, refresh]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-background">
      <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      <div className="text-sm text-muted-foreground">Completing sign-in…</div>
    </div>
  );
}
