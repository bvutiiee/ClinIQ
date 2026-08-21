import axios from "axios";
import { getIdentity } from "@/lib/doctorIdentity";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

export const http = axios.create({
  baseURL: API,
  withCredentials: true,
  headers: { "Content-Type": "application/json" },
});

// Attach the current doctor identity on every request. When no doctor is set
// the backend falls back to unscoped (all-patient) behaviour — matching prior
// tests. Once real auth is added, replace getIdentity() to read from the
// auth session and this interceptor stays unchanged.
http.interceptors.request.use((config) => {
  const me = getIdentity();
  if (me?.id) {
    config.headers["X-Doctor-Id"] = me.id;
    if (me.name) config.headers["X-Doctor-Name"] = me.name;
  }
  return config;
});

// 401 handler — if AUTH_REQUIRED=true on the backend, any write from an
// unauthenticated client will 401. Bounce to /login (skip when already there
// or when the failing call is the /auth/me probe on cold start).
let _redirecting = false;
http.interceptors.response.use(
  (r) => r,
  (err) => {
    const status = err?.response?.status;
    const url = err?.config?.url || "";
    const path = typeof window !== "undefined" ? window.location.pathname : "";
    if (
      status === 401 &&
      !_redirecting &&
      !url.includes("/auth/") &&
      path !== "/login"
    ) {
      _redirecting = true;
      try {
        // Let the user see the current toast for a moment before we bounce
        setTimeout(() => {
          window.location.href = "/login";
        }, 600);
      } catch { /* SSR safety */ }
    }
    return Promise.reject(err);
  },
);

export const createSession = (body) => http.post("/sessions", body).then((r) => r.data);
export const listSessions = () => http.get("/sessions").then((r) => r.data);
export const getSession = (id) => http.get(`/sessions/${id}`).then((r) => r.data);
export const endSession = (id) => http.post(`/sessions/${id}/end`).then((r) => r.data);
export const renameSpeaker = (id, speakerId, label) =>
  http.patch(`/sessions/${id}/speakers/${speakerId}`, { label }).then((r) => r.data);
export const generateReport = (id) => http.post(`/sessions/${id}/report`).then((r) => r.data);
export const getSessionSummary = (id) => http.get(`/sessions/${id}/summary`).then((r) => r.data);
export const extractEntities = (id) => http.post(`/sessions/${id}/extract-entities`).then((r) => r.data);

// Patient timelines
export const listPatients = () => http.get("/patients").then((r) => r.data);
export const getPatientTimeline = (pk) => http.get(`/patients/${pk}`).then((r) => r.data);

// Prescriptions
export const listPrescriptions = (params = {}) => http.get("/prescriptions", { params }).then((r) => r.data);
export const getPrescription = (rid) => http.get(`/prescriptions/${rid}`).then((r) => r.data);
export const createPrescription = (body) => http.post("/prescriptions", body).then((r) => r.data);
export const draftPrescriptionFromSession = (sid) => http.post(`/sessions/${sid}/prescription`).then((r) => r.data);
export const updatePrescription = (rid, body) => http.patch(`/prescriptions/${rid}`, body).then((r) => r.data);
export const deletePrescription = (rid) => http.delete(`/prescriptions/${rid}`).then((r) => r.data);
export const prescriptionPdfUrl = (rid) => `${API}/prescriptions/${rid}/pdf`;

// --- Context-Aware Prescription Intelligence -------------------------------
export const searchMedicines = (q, sessionId, limit = 12) =>
  http.get("/medicines/search", { params: { q, session_id: sessionId, limit } }).then((r) => r.data);
export const getRxWorkspaceContext = (rid) =>
  http.get(`/prescriptions/${rid}/workspace-context`).then((r) => r.data);
export const rxAiSuggestMed = (rid, body) =>
  http.post(`/prescriptions/${rid}/ai-suggest-med`, body).then((r) => r.data);
export const rxAiRank = (rid, candidates) =>
  http.post(`/prescriptions/${rid}/ai-rank`, { candidates }).then((r) => r.data);
export const confirmPrescription = (rid, body) =>
  http.post(`/prescriptions/${rid}/confirm`, body).then((r) => r.data);
export const getPatientPlan = (rid, lang = "en") =>
  http.get(`/prescriptions/${rid}/patient-plan`, { params: { lang } }).then((r) => r.data);
export const getRxCompleteness = (rid) =>
  http.get(`/prescriptions/${rid}/completeness`).then((r) => r.data);

// Cross-session voice memory
export const listVoiceProfiles = () => http.get("/voice-profiles").then((r) => r.data);
export const saveVoiceProfile = (session_id, speaker_id, label) =>
  http.post("/voice-profiles", { session_id, speaker_id, label }).then((r) => r.data);
export const deleteVoiceProfile = (pid) =>
  http.delete(`/voice-profiles/${pid}`).then((r) => r.data);

export async function uploadChunk(id, blob, seq, hintLanguage) {
  const form = new FormData();
  form.append("audio", blob, `chunk-${seq}.webm`);
  form.append("seq", String(seq));
  if (hintLanguage) form.append("hint_language", hintLanguage);
  const me = getIdentity();
  const headers = { "Content-Type": "multipart/form-data" };
  if (me?.id) {
    headers["X-Doctor-Id"] = me.id;
    if (me.name) headers["X-Doctor-Name"] = me.name;
  }
  const res = await axios.post(`${API}/sessions/${id}/chunk`, form, {
    headers,
    timeout: 60000,
  });
  return res.data;
}

export const reportPdfUrl = (id) => `${API}/sessions/${id}/report.pdf`;

// --- OPD kiosk / queue -----------------------------------------------------
// Kiosk endpoints are patient-facing (no doctor identity). Use raw axios so
// the doctor-id interceptor doesn't tag public traffic.
const publicHttp = axios.create({ baseURL: API, headers: { "Content-Type": "application/json" } });

export const opdSendOtp   = (phone)             => publicHttp.post("/opd/otp/send",    { phone }).then(r => r.data);
export const opdVerifyOtp = (phone, code)       => publicHttp.post("/opd/otp/verify",  { phone, code }).then(r => r.data);
export const opdRegister  = (payload)           => publicHttp.post("/opd/register",    payload).then(r => r.data);
export const opdGetRegistration = (rid)         => publicHttp.get(`/opd/queue/${rid}`).then(r => r.data);

// Queue management endpoints — use authenticated `http` client
export const opdListQueue = (params = {})       => http.get("/opd/queue", { params }).then(r => r.data);
export const opdUpdateStatus = (rid, body)      => http.patch(`/opd/queue/${rid}`, body).then(r => r.data);
export const opdStartConsultation = (rid)       => http.post(`/opd/queue/${rid}/start-consultation`).then(r => r.data);

// --- Patient portal (magic link) -------------------------------------------
export const portalCreateInvite = (payload) => http.post("/patient-portal/invite", payload).then(r => r.data);
export const portalRevokeInvite = (inviteId) => http.post(`/patient-portal/invites/${inviteId}/revoke`).then(r => r.data);
export const portalListInvites  = (patientId) => http.get(`/patient-portal/invites/${patientId}`).then(r => r.data);

// --- Admin: Staff & Departments ---------------------------------------------
export const listStaff       = (params = {}) => http.get("/staff", { params }).then(r => r.data);
export const getStaff        = (id)          => http.get(`/staff/${id}`).then(r => r.data);
export const createStaff     = (body)        => http.post("/staff", body).then(r => r.data);
export const updateStaff     = (id, body)    => http.patch(`/staff/${id}`, body).then(r => r.data);
export const deleteStaff     = (id)          => http.delete(`/staff/${id}`).then(r => r.data);
export const listDepartments = ()            => http.get("/departments").then(r => r.data);
export const createDepartment = (body)       => http.post("/departments", body).then(r => r.data);
export const updateDepartment = (id, body)   => http.patch(`/departments/${id}`, body).then(r => r.data);
export const deleteDepartment = (id)         => http.delete(`/departments/${id}`).then(r => r.data);
// Public patient-facing lookups (no doctor headers)
export const portalRead = (token) => publicHttp.get(`/patient-portal/session/${token}`).then(r => r.data);
export const portalRxPdfUrl      = (token, rid) => `${API}/patient-portal/rx/${token}/${rid}.pdf`;
export const portalSessionPdfUrl = (token, sid) => `${API}/patient-portal/session/${token}/report.pdf?sid=${sid}`;
