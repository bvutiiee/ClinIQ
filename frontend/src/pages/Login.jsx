import { Activity, LogIn, ShieldCheck, Zap, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { Navigate } from "react-router-dom";

// REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH
function goToGoogleAuth() {
  const redirectUrl = window.location.origin + "/"; // land on dashboard after auth
  window.location.href = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirectUrl)}`;
}

export default function Login() {
  const { user, loading } = useAuth();
  if (loading) return <div className="min-h-screen flex items-center justify-center text-muted-foreground text-sm">Checking session…</div>;
  if (user) return <Navigate to="/" replace />;

  return (
    <div className="min-h-screen grid md:grid-cols-2 bg-background">
      <div className="flex flex-col justify-between p-10 md:p-14 bg-[hsl(163_38%_18%)] text-[hsl(40_20%_98%)]">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-md flex items-center justify-center bg-white/10">
            <Activity className="w-5 h-5" />
          </span>
          <div className="font-display font-extrabold tracking-tight text-lg">
            CliniQ<span className="text-[hsl(10_45%_66%)]">.</span>
          </div>
        </div>
        <div className="space-y-6">
          <h1 className="font-display text-4xl md:text-5xl font-extrabold tracking-tight leading-[1.02]">
            Every voice in the room —<br />
            <span className="text-[hsl(10_45%_66%)]">now signed in.</span>
          </h1>
          <p className="text-white/70 leading-relaxed max-w-md">
            Sign in with Google to get your own private patient timeline,
            saved voice library, and prescription history — scoped to just you,
            secured with an httpOnly session cookie.
          </p>
          <ul className="space-y-2.5 text-sm text-white/70">
            <li className="flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-white" /> httpOnly session · 7-day expiry · sign out anywhere</li>
            <li className="flex items-center gap-2"><Users className="w-4 h-4 text-white" /> Your patients + your prescriptions, not the whole clinic's</li>
            <li className="flex items-center gap-2"><Zap className="w-4 h-4 text-white" /> One-click Google — no passwords, no invites</li>
          </ul>
        </div>
        <div className="text-[11px] font-mono-clin uppercase tracking-widest text-white/50">
          diarization · clinical copilot · voice profiling
        </div>
      </div>

      <div className="flex flex-col items-center justify-center p-10 md:p-14">
        <div className="w-full max-w-sm">
          <h2 className="font-display text-2xl font-extrabold tracking-tight">Sign in to continue</h2>
          <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
            Use your Google account. First-time sign-in creates your workspace automatically.
          </p>
          <div className="mt-8 space-y-3">
            <Button
              onClick={goToGoogleAuth}
              data-testid="login-google-btn"
              size="lg"
              className="w-full h-11 rounded-full text-sm font-semibold justify-center"
            >
              <LogIn className="w-4 h-4" /> Continue with Google
            </Button>
            <div className="text-[11px] font-mono-clin text-muted-foreground text-center">
              You'll be redirected to Google and returned here signed in.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
