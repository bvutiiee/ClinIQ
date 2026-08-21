import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/contexts/AuthContext";
import AuthCallback from "@/components/AuthCallback";
import AppShell from "@/components/AppShell";
import Home from "@/pages/Home";
import Sessions from "@/pages/Sessions";
import LiveSession from "@/pages/LiveSession";
import SessionDetail from "@/pages/SessionDetail";
import MedicalSummary from "@/pages/MedicalSummary";
import PatientList from "@/pages/PatientList";
import PatientTimeline from "@/pages/PatientTimeline";
import PrescriptionList from "@/pages/PrescriptionList";
import PrescriptionEditor from "@/pages/PrescriptionEditor";
import RxStart from "@/pages/rx/RxStart";
import RxWorkspace from "@/pages/rx/RxWorkspace";
import Login from "@/pages/Login";
import KioskPage from "@/pages/kiosk/KioskPage";
import OpdQueue from "@/pages/opd/OpdQueue";
import OpdStatus from "@/pages/opd/OpdStatus";
import PatientPortal from "@/pages/portal/PatientPortal";
import StaffList from "@/pages/admin/StaffList";
import StaffDetail from "@/pages/admin/StaffDetail";
import Departments from "@/pages/admin/Departments";
import { useAuth } from "@/contexts/AuthContext";
import { Navigate as RRNavigate } from "react-router-dom";

function RequireAdmin({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="p-12 text-center text-muted-foreground">Loading…</div>;
  if (!user) return <RRNavigate to="/login" replace />;
  if (user.role !== "admin") {
    return (
      <div className="max-w-md mx-auto p-12 text-center">
        <h1 className="font-display text-2xl font-extrabold">Admin only</h1>
        <p className="text-sm text-muted-foreground mt-2">
          You're signed in as <b>{user.role}</b>. This page is restricted to administrators.
        </p>
      </div>
    );
  }
  return children;
}

function AppRouter() {
  const location = useLocation();
  // CRITICAL: detect the OAuth session_id in the URL fragment during render
  // (not in useEffect) so it takes precedence over any /me check that might
  // otherwise race and 401 before the session cookie is set.
  if (location.hash?.includes("session_id=")) {
    return <AuthCallback />;
  }
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/kiosk" element={<KioskPage />} />
      <Route path="/opd/status/:regId" element={<OpdStatus />} />
      <Route path="/portal/:token" element={<PatientPortal />} />
      <Route element={<AppShell />}>
        <Route path="/" element={<Home />} />
        <Route path="/opd" element={<OpdQueue />} />
        <Route path="/sessions" element={<Sessions />} />
        <Route path="/sessions/:id/live" element={<LiveSession />} />
        <Route path="/sessions/:id/summary" element={<MedicalSummary />} />
        <Route path="/sessions/:id" element={<SessionDetail />} />
        <Route path="/patients" element={<PatientList />} />
        <Route path="/patients/:pk" element={<PatientTimeline />} />
        <Route path="/prescriptions" element={<PrescriptionList />} />
        <Route path="/prescriptions/new" element={<RxStart />} />
        <Route path="/prescriptions/legacy/new" element={<PrescriptionEditor />} />
        <Route path="/prescriptions/:rid/workspace" element={<RxWorkspace />} />
        <Route path="/prescriptions/:rid" element={<PrescriptionEditor />} />
        <Route path="/admin/staff"          element={<RequireAdmin><StaffList /></RequireAdmin>} />
        <Route path="/admin/staff/:staffId" element={<RequireAdmin><StaffDetail /></RequireAdmin>} />
        <Route path="/admin/departments"    element={<RequireAdmin><Departments /></RequireAdmin>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <div className="App">
      <BrowserRouter>
        <AuthProvider>
          <AppRouter />
        </AuthProvider>
      </BrowserRouter>
      <Toaster position="top-right" richColors closeButton />
    </div>
  );
}
