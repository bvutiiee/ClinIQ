import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Layout } from "@/components/layout";

import Home from "@/pages/home";
import NewConsultation from "@/pages/new-consultation";
import RecordConsultation from "@/pages/record-consultation";
import SummaryConsultation from "@/pages/summary-consultation";
import PrescriptionDraft from "@/pages/prescription-draft";
import PatientTimeline from "@/pages/patient-timeline";
import Patients from "@/pages/patients";
import Prescriptions from "@/pages/prescriptions";
import History from "@/pages/history";
import Settings from "@/pages/settings";
import NotFound from "@/pages/not-found";

const queryClient = new QueryClient();

function Router() {
  return (
    <Switch>
      <Route path="/">
        <Layout><Home /></Layout>
      </Route>
      <Route path="/consultation/new">
        <Layout><NewConsultation /></Layout>
      </Route>
      <Route path="/consultation/:id/record">
        <Layout><RecordConsultation /></Layout>
      </Route>
      <Route path="/consultation/:id/summary">
        <Layout><SummaryConsultation /></Layout>
      </Route>
      <Route path="/consultation/:id/prescription">
        <Layout><PrescriptionDraft /></Layout>
      </Route>
      <Route path="/patient/:patientId/timeline">
        <Layout><PatientTimeline /></Layout>
      </Route>
      <Route path="/patients">
        <Layout><Patients /></Layout>
      </Route>
      <Route path="/prescriptions">
        <Layout><Prescriptions /></Layout>
      </Route>
      <Route path="/history">
        <Layout><History /></Layout>
      </Route>
      <Route path="/settings">
        <Layout><Settings /></Layout>
      </Route>
      <Route>
        <Layout><NotFound /></Layout>
      </Route>
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
