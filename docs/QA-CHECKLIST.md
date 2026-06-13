# ClinIQ — manual QA checklist

Use this for a full pass after env or code changes. Mark each row **Pass / Fail** and note the consult ID if something breaks.

## Prerequisites

- [ ] Postgres running; `DATABASE_URL` set; schema pushed (`pnpm --filter @workspace/db run push`).
- [ ] `AI_INTEGRATIONS_OPENAI_BASE_URL` and `AI_INTEGRATIONS_OPENAI_API_KEY` set (summaries, translation, Whisper).
- [ ] **Whisper path:** `USE_WHISPER_PIPELINE=true`, `VITE_USE_WHISPER_PIPELINE=true`, `ffmpeg` installed (`brew install ffmpeg`).
- [ ] **Deepgram path (non-Whisper):** `DEEPGRAM_API_KEY` set; `VITE_USE_WHISPER_PIPELINE=false` if testing live streaming.
- [ ] **Google STT (Odia secondary):** `GOOGLE_SERVICE_ACCOUNT_JSON` (or legacy key) if testing dual-ASR alignment.
- [ ] App running: `bash scripts/start-dev.sh` (or equivalent); frontend proxy to API OK: `curl -s http://127.0.0.1:5173/api/healthz` → `{"status":"ok"}`.

## Global

| # | Check | Pass? |
|---|--------|-------|
| G1 | `GET /api/healthz` returns 200 | |
| G2 | `GET /api/system-health` returns JSON without repeated DB errors | |
| G3 | No red Vite error overlay on navigation | |
| G4 | Browser console: no uncaught errors on main flows | |

## Sidebar: Dashboard (`/`)

| # | Check | Pass? |
|---|--------|-------|
| D1 | Page loads: title “Dashboard”, stats cards show numbers | |
| D2 | “Recent Consultations” lists rows or empty state (not stuck loading) | |
| D3 | “Start Consultation” → `/consultation/new` | |
| D4 | “View all” → `/history` | |

## New consultation (`/consultation/new`)

| # | Check | Pass? |
|---|--------|-------|
| N1 | Form validates (name min length) | |
| N2 | Optional patient ID accepted | |
| N3 | Similar-patient search (if typing) returns or fails gracefully | |
| N4 | Submit → **201** → redirect to `/consultation/:id/record` | |
| N5 | On failure, toast shows real error (not only “unexpected”) | |

## Live consultation (`/consultation/:id/record`)

| # | Check | Pass? |
|---|--------|-------|
| L1 | “Start Recording” works with mic permission | |
| L2 | Timer runs; “Stop” ends session | |
| L3 | **Whisper:** transcript entries appear every ~5s after speaking (not only first chunk) | |
| L4 | **Deepgram:** entries appear when key is real (not `demo-key`) | |
| L5 | After **4+** entries, live clinical analysis updates (or no silent failure) | |
| L6 | “Finish & Summarize” enabled when transcript non-empty; navigates to summary | |

## Consultation summary / “report” (`/consultation/:id/summary`)

*There is no separate “Reports” tab — this page is the post-visit report.*

| # | Check | Pass? |
|---|--------|-------|
| S1 | Consultation metadata (patient) visible | |
| S2 | Generate / refresh summary succeeds; text readable | |
| S3 | Clinical entities / extraction if exposed in UI works | |
| S4 | Follow-up plan generation if button exists | |
| S5 | No infinite spinner; errors surfaced | |

## Prescription draft (`/consultation/:id/prescription`)

| # | Check | Pass? |
|---|--------|-------|
| P1 | Generate prescription draft succeeds | |
| P2 | Edit and save (PATCH) persists; reload shows data | |
| P3 | Navigate away and back — draft still there | |

## History (`/history`)

| # | Check | Pass? |
|---|--------|-------|
| H1 | List loads | |
| H2 | Search filter works | |
| H3 | Status filter (all / completed / active) works | |
| H4 | Row opens record or summary route correctly | |

## Patient timelines (`/patients` → `/patient/:patientId/timeline`)

| # | Check | Pass? |
|---|--------|-------|
| T1 | `/patients` lists patients derived from consultations | |
| T2 | Click patient → timeline shows visits | |
| T3 | Empty state OK when no patients | |

## Prescriptions hub (`/prescriptions`)

| # | Check | Pass? |
|---|--------|-------|
| R1 | Sections “with draft” / “generate” render logically | |
| R2 | Click row → `/consultation/:id/prescription` | |

## Failure diagnostics

If any check fails:

1. Note **route**, **consultation id**, and **what you clicked**.
2. Run: `tail -n 120 scripts/.logs/api-dev.log`
3. For frontend-only issues: browser DevTools → Network → failing `/api/...` request (status + response).

## Hospital-fit reminders (what this prototype validates)

| Pain area | What ClinIQ exercises |
|-----------|------------------------|
| Documentation burden | Live capture → structured summary |
| Multilingual care | ASR + normalization + translation layer |
| Continuity | History + patient timeline |
| Medico-legal caution | AI drafts + explicit human review on Rx/summary |

---

*Last updated for routes in `artifacts/cliniq/src/App.tsx` and API under `artifacts/api-server/src/routes/consultations.ts`.*
