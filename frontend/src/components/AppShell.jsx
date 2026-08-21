import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  LayoutDashboard, Mic, History, Users2, Pill, Settings, Activity, Ticket, HeartPulse,
  UserCog, Building2, Shield,
} from "lucide-react";
import DoctorIdentityChip from "@/components/DoctorIdentityChip";
import ECGLine from "@/components/decor/ECGLine";
import LiveDot from "@/components/decor/LiveDot";
import { useAuth } from "@/contexts/AuthContext";

// Role-based nav. `roles: undefined` means visible to everyone authed.
const NAV = [
  { to: "/",              label: "Dashboard",         icon: LayoutDashboard, exact: true, roles: undefined },
  { to: "/",              label: "New Consultation",  icon: Mic,                          roles: ["doctor", "admin"] },
  { to: "/opd",           label: "OPD Queue",         icon: Ticket,                       roles: ["opd_staff", "doctor", "nurse", "admin"] },
  { to: "/sessions",      label: "History",           icon: History,                      roles: ["doctor", "admin"] },
  { to: "/patients",      label: "Patient Timelines", icon: Users2,                       roles: ["doctor", "nurse", "opd_staff", "admin"] },
  { to: "/prescriptions", label: "Prescriptions",     icon: Pill,                         roles: ["doctor", "admin"] },
  // Admin-only cluster
  { to: "/admin/staff",       label: "Staff",       icon: UserCog,   roles: ["admin"], adminGroup: true },
  { to: "/admin/departments", label: "Departments", icon: Building2, roles: ["admin"], adminGroup: true },
];

export default function AppShell() {
  const loc = useLocation();
  const { user } = useAuth();
  const role = user?.role || "doctor";
  const canSee = (item) => !item.roles || item.roles.includes(role);
  const nav = NAV.filter(canSee);
  const adminItems = nav.filter(n => n.adminGroup);
  const mainItems  = nav.filter(n => !n.adminGroup);

  return (
    <div className="min-h-screen flex bg-background">
      <aside className="hidden md:flex md:w-[240px] flex-col border-r border-border bg-card relative">
        <Link to="/" className="flex items-center gap-2 px-5 pt-6 pb-6 group">
          <span
            className="w-10 h-10 rounded-md flex items-center justify-center relative"
            style={{ background: "hsl(163 38% 18%)" }}
          >
            <Activity className="w-5 h-5 text-white" />
            <span className="absolute -top-1 -right-1"><LiveDot color="hsl(10 55% 55%)" size={5} /></span>
          </span>
          <div>
            <div className="font-display text-lg font-extrabold tracking-tight leading-none">
              CliniQ<span className="text-[hsl(10_45%_56%)]">.</span>
            </div>
            <div className="text-[9px] font-mono-clin uppercase tracking-widest text-muted-foreground mt-1">
              {role === "admin" ? "admin console" : role === "opd_staff" ? "reception" : "clinical copilot"}
            </div>
          </div>
        </Link>

        <div className="px-5 pb-4">
          <div className="ecg-strip" style={{ color: "hsl(163 45% 30%)" }}>
            <ECGLine height={22} strokeWidth={1.4} opacity={0.7} />
          </div>
        </div>

        <div className="px-5 pb-2 text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground">
          Workspace
        </div>
        <nav className="flex-1 px-2 space-y-0.5 overflow-y-auto">
          {mainItems.map((n) => (
            <NavItem key={n.label} n={n} loc={loc} />
          ))}
          {adminItems.length > 0 && (
            <>
              <div className="px-3 pt-4 pb-1 text-[10px] font-mono-clin uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                <Shield className="w-3 h-3" /> Admin
              </div>
              {adminItems.map((n) => <NavItem key={n.label} n={n} loc={loc} />)}
            </>
          )}
        </nav>

        <div className="px-2 pb-2 space-y-0.5">
          <button
            disabled
            className="w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm text-muted-foreground opacity-60"
            title="soon"
          >
            <Settings className="w-4 h-4" /> Clinic Settings
          </button>
        </div>

        <div className="mx-2 mb-2 border-t border-border pt-2">
          <DoctorIdentityChip />
        </div>

        <div className="mx-4 mb-4 rounded-md border border-[hsl(163_25%_82%)] bg-[hsl(163_30%_96%)] overflow-hidden">
          <div className="flex items-center gap-2 px-3 py-2">
            <HeartPulse className="w-3.5 h-3.5 text-[hsl(163_38%_18%)]" />
            <span className="text-[10px] font-mono-clin uppercase tracking-widest text-[hsl(163_38%_18%)]">
              Scribe · Whisper V3
            </span>
            <span className="ml-auto"><LiveDot color="hsl(163 55% 40%)" /></span>
          </div>
          <div className="px-3 pb-2" style={{ color: "hsl(163 45% 30%)" }}>
            <ECGLine height={14} strokeWidth={1.1} opacity={0.65} />
          </div>
        </div>
      </aside>
      <main className="flex-1 min-w-0">
        <Outlet />
      </main>
    </div>
  );
}

function NavItem({ n, loc }) {
  return (
    <NavLink
      to={n.to}
      end={n.exact}
      className={({ isActive }) => {
        const active = (n.exact ? isActive : (isActive || loc.pathname.startsWith(n.to))) && !n.dim;
        return `flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors ${
          active ? "bg-[hsl(163_30%_92%)] text-[hsl(163_38%_18%)] font-semibold"
                 : "text-muted-foreground hover:bg-[hsl(40_15%_94%)]"
        }`;
      }}
      data-testid={`nav-${n.label.toLowerCase().replace(/\s+/g, "-")}`}
    >
      <n.icon className="w-4 h-4" /> {n.label}
    </NavLink>
  );
}

