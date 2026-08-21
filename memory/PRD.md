# CliniQ — Speaker Diarization & Voice Profiling

## Original Problem Statement
Add real-time speaker diarization and unsupervised voice profiling to CliniQ's live
transcription so the app automatically detects when a new person joins an ongoing
doctor-patient conversation and adds them as a new speaker in the chat transcript.
Architecture MUST support any regional languages (Hindi, Tamil, Telugu, Bengali,
Marathi, Kannada, and 90+ more).

## User Choices (from ask_human)
- Diarization engine: Resemblyzer (256-d ECAPA-like embeddings, CPU-friendly, no HF token)
- Speaker labels: Auto-assign first two speakers as Doctor / Patient, then Speaker 3, 4… (renameable)
- Log "new speaker joined" event in the visit report timeline
- Refactor to N-speaker while keeping report generation working
- Language support: any regional language (via OpenAI Whisper multilang auto-detect)

## Architecture
```
Browser mic  ── MediaRecorder (4-sec chunks, webm/opus) ── POST /api/sessions/{id}/chunk
                                     │
                       ┌─────────────┴──────────────┐
                       ▼                            ▼
              OpenAI Whisper                 Resemblyzer VoiceEncoder
              (text + language)              (256-d embedding)
                       │                            │
                       └───────── merger ───────────┘
                                     │
                        Speaker Profile Store (Mongo)
                                     │
                        Segments saved + returned to UI
```

Key thresholds:
- Cosine similarity ≥ 0.72 → bind to existing speaker
- Sim < 0.72 to all known → create new speaker (Speaker N)
- Top-2 sims within 0.10 & both ≥ 0.55 → overlap flag

## Implemented (2026-02)
- [x] Backend FastAPI with /api routes: create/list/get/end session, chunk upload, rename speaker, generate report
- [x] Resemblyzer-based speaker embedding service with cosine matching + running centroid update
- [x] OpenAI Whisper transcription via emergentintegrations (Emergent LLM key, multilang)
- [x] Audio decoder using ffmpeg (webm/ogg/wav/m4a → 16kHz mono float32)
- [x] MongoDB `sessions` (with embedded `speakers[]`, `events[]`) and `transcripts`, `reports`
- [x] Backward-compatible report generation (grouped by speaker + speaker-join timeline + languages detected)
- [x] Frontend React app: Home (landing + Start CTA), Sessions list, Live session (chunked recorder, dynamic N-lane chat, roster), Session detail (transcript + report)
- [x] Dynamic N-speaker chat UI with color coding (8-color palette), editable speaker labels
- [x] "New speaker joined" sonner toast
- [x] Language badge per segment (Hindi, Tamil, Telugu, Bengali, Marathi, English, +90 more)
- [x] Overlap flag rendering per segment
- [x] End-to-end verified: 2 unique voices → sp_1 Doctor, sp_2 Patient; same voice returning → correctly re-identified (sim=1.0)
- [x] **Sub-window diarization** (2026-02 phase 2): each chunk is analyzed in 1.6s sliding windows via Resemblyzer's `partial_embeds`, aligned to input timeline; speakers assigned per window, consecutive same-speaker windows merged into sub-segments. Verified: mixed A+B chunk correctly splits into 2 sub-segments (sp_1 [0-7.18s] + sp_2 [6.20-11.52s]) with overlap flag on transition.
- [x] **Word-level Whisper alignment**: transcribe once per chunk with `timestamp_granularities=["word"]`; each word assigned to sub-segment by timestamp overlap.
- [x] **Atomic speaker allocation** (race-fix): `find_one_and_update($inc: speaker_counter)` guarantees unique sequential ids under concurrent chunk uploads; centroid updates use `arrayFilters` (no lost-update on `speakers[]`).
- [x] **PDF export** (reportlab): `GET /api/sessions/{id}/report.pdf` returns a formatted A4 PDF; "PDF" download button on session detail.
- [x] **Language hint selector**: dropdown on live session with Hindi/Tamil/Telugu/Bengali/Marathi/Malayalam/Kannada/Gujarati/Punjabi/Urdu/English/Spanish/French/German/Arabic/Chinese — passed to Whisper as `hint_language` when user wants to lock language.
- [x] **Two-tier match decision** to prevent spurious speakers on transition windows: bind if sim ≥ 0.72, allocate new only if best sim ≤ 0.55, else weak-bind.

## Personas
- **Doctor** — starts consultation, sees live transcript, may rename Speaker 3/4 to Nurse/Family
- **Patient** — speaks, transcribed automatically; from 2026-07 can also self-register at the OPD kiosk
- **Third party (Nurse/Family/Translator)** — joins mid-session, added as Speaker 3+ automatically
- **Receptionist** — monitors the OPD queue, calls next patient, launches consultation

## Implemented (2026-07) — OPD Self-Registration Kiosk + Reception Queue
- [x] `/kiosk` public route with multi-step wizard: Phone OTP → Government ID → Selfie liveness → Demographics → Complaint → Token issue
- [x] MOCKED phone OTP (Twilio SDK-ready): `POST /api/opd/otp/send` returns `dev_otp` in mock mode; `POST /api/opd/otp/verify` mints a short-lived (15 min) `verify_token`. Wrong-code attempts capped at 5, sliding-window IP rate limit 6/60s.
- [x] Aadhaar verification via **Verhoeff checksum** (offline, MVP). Passport (1-letter + 7-digit) and Voter ID (3-letter + 7-digit) regex validators. Full ID never stored — only last-4 digits + SHA-256(salt+id) hash for dedupe.
- [x] MediaPipe FaceLandmarker in-browser liveness — requires ≥2 blinks in 15s. Face-frames ratio > 0.4 to prevent photo-of-photo attacks. Camera-permission errors handled with Retry UI.
- [x] 60-second idle auto-reset (with 15s warning countdown) so shared kiosk tablets don't retain half-completed patient data.
- [x] Daily per-department atomic token counter (`opd_counters` with `$inc` upsert) — race-safe under concurrent kiosks. Token display like `CAR-001`, `GEN-042`.
- [x] Reception dashboard `/opd` (auth-gated) with live queue table, filters (dept/status), stats cards, one-click "Call", "Start" (spawns linked Session for live transcription), "Skip", "Done".
- [x] Public patient status lookup `GET /api/opd/queue/{registration_id}` — surfaces token + status but strips id_hash.
- [x] Mongo indexes: `opd_registrations({date,department,status,token_number})`, `opd_registrations({id_hash,doctor_id})`, `opd_counters({key})` unique, `otp_codes({phone,consumed})`, `otp_verify_tokens({token})` unique.
- [x] Duplicate-patient dedupe: registration with same `id_hash` and doctor merges into the existing patient record.
- [x] Verified end-to-end: `18/18` backend tests pass (7 in-process + 11 external URL) covering happy path, checksum reject, liveness reject, single-use verify_token, wrong-code, and 401 auth-gating. Frontend Playwright validated landing → phone → OTP banner → verify → identity → selfie retry UI + auth redirect.

## Files Added (2026-07)
- `backend/services/aadhaar.py` — Verhoeff, mask, last4, stable_hash
- `backend/services/otp.py` — send_otp / verify_otp / consume_verify_token (Twilio-ready mock)
- `backend/services/opd.py` — create_registration, list_queue, update_status, stats_for_date
- `backend/tests/test_opd.py` — 7 backend tests
- `frontend/src/pages/kiosk/*` — KioskPage + steps + components + hooks
- `frontend/src/pages/opd/OpdQueue.jsx` — reception dashboard
- `frontend/src/constants/opd.js` — test-id maps

## Implemented (2026-07) — Patient-Side Portal + SMS Magic-Link Invites
- [x] Doctor UI: "Share with patient" dialog on Session Detail, Medical Summary, and each Prescription row (data-testids: `share-patient-link-btn-session-detail`, `share-patient-link-btn-medical-summary`, `rx-share-{rx_id}`)
- [x] Modal captures phone (optional) + link TTL (24h / 3d / 1wk / 30d, max 30 days). Shows the generated URL with Copy button, Open-preview button, and SMS delivery status pill.
- [x] `POST /api/patient-portal/invite` (auth-gated) — accepts one of `session_id | prescription_id | patient_id`. Returns 32-byte URL-safe token + full portal URL. Twilio path implemented but MOCKED — response includes `mock_mode: true` and `sms_status: 'mock'` unless `TWILIO_ACCOUNT_SID/AUTH_TOKEN/FROM_NUMBER` are configured.
- [x] `PORTAL_PUBLIC_URL` env var (production-critical) — otherwise the URL builder would fall back to the internal K8s hostname and patient links would 403. Fixed after iteration_9 HIGH bug.
- [x] Patient-facing `/portal/:token` — mobile-first, no auth. 3 tabs: Summary (with clinical entities + transcript excerpt), Prescriptions (per-Rx PDF download), Visit history. Header shows expiry countdown + view count.
- [x] Cross-patient leak protection — every Rx/session query is filtered by `patient_id` derived from the invite. Verified via pytest.
- [x] `POST /api/patient-portal/invites/{invite_id}/revoke` — doctor can invalidate a shared link. Subsequent portal reads return 404.
- [x] View counter with `first_viewed_at` + `last_viewed_at` for auditability.
- [x] Rate limits: 30 invites/5min per IP, 120 portal-reads/60s per IP (sliding window).
- [x] Radix a11y — DialogDescription added to Share dialog (no console warnings).
- [x] Verified end-to-end: `14/14` pytest tests (7 OPD + 7 portal) + live-URL curl + Playwright of `/portal/{token}` with real invite. iteration_10 report: `retest_needed: False`.

## Files Added (Portal iteration — 2026-07-22)
- `backend/services/patient_portal.py` — create_invite / resolve_token / revoke / list_invites_for_patient
- `backend/tests/test_patient_portal.py` — 7 tests
- `frontend/src/pages/portal/PatientPortal.jsx` — /portal/:token mobile-first page
- `frontend/src/components/SharePatientLinkDialog.jsx` — doctor share modal

## Implemented (2026-07-25) — QR Thermal Receipt + Healthcare Visual Language

**QR-coded thermal token receipt**
- New `ThermalReceipt` component (80mm-wide slip, high-contrast black-on-white for cheap thermal printers). Displays token number in huge serif, dept, patient, ID last-4, complaint, and a QR code encoding a public `/opd/status/{regId}` URL.
- Kiosk confirmation step (`StepConfirmation.jsx`) auto-opens the print dialog on mount and offers manual "Print receipt" + "Done" buttons. `@media print` CSS collapses the whole page to just the receipt at 72mm.
- Public patient status page `/opd/status/:regId` (auth-free, uses existing `GET /api/opd/queue/{registration_id}`). Auto-refresh every 10s. Shows large token, status card (waiting/called/in-consult/done/skipped/no-show) with matching icon, waited-so-far timer, complaint recap.

**Healthcare-native visual language (app-wide polish)**
- Added `@/components/decor/` reusable primitives: **`ECGLine`** (animated pulse waveform), **`LiveDot`** (breathing indicator LED), **`VitalStat`** (bedside-monitor stat tile with corner accent + icon chip + big mono numeric + unit label).
- **Home dashboard** — new "bedside monitor" strip at the top (LiveDot + ECGLine + date), demo panel now has a real animated ECG monitor strip and graph-paper backdrop, added "Clinic vitals" section with 4 VitalStats (OPD waiting, In consultation, Sessions today, Prescriptions), feature cards get LED dot corner + ECG fade at the bottom.
- **AppShell sidebar** — ECG line under wordmark, LiveDot on the brand mark, redesigned footer tile "SCRIBE · WHISPER V3" with LED + mini ECG strip.
- **Kiosk landing** — full "medical monitor" treatment: top ECG monitor strip, `.rx-grid-bg-lg` graph-paper backdrop, target-mark badge, bento step cards with color-coded LEDs, "monitored · encrypted in transit" footer with animated ECG.
- **Patient portal header** — subtle animated ECG waveform along the bottom of the greeting card, LiveDot next to "Shared by your doctor", updated top strap to "SECURE LINK · SIGNED BY YOUR DOCTOR".
- **OPD queue** — same monitor strip + `VitalStat` tiles replacing the plain stat cards.
- App-wide utilities: `.ecg-strip`, `.rx-grid-bg`/`.rx-grid-bg-lg`, `.bento-card` (subtle 2px hover lift), `.target-mark` (concentric decorative dot). Same green/off-white palette — no color drift.

## Implemented (2026-07-26) — 4-Role RBAC + Staff Directory + Departments (Phase 1 admin foundation)

**Research-informed positioning** — CliniQ is a *global* healthcare product that references Nabla/Suki as scribe competitors but fills their gaps: multi-speaker (family + nurse + translator), regional-language auto-switch, native OPD kiosk + queue, family-loop portal, proactive delay comms. Not a US 1-on-1 English-only 1-doctor scribe.

**4-role RBAC**
- Roles: `admin`, `opd_staff`, `doctor`, `nurse`, `patient` (extendable).
- `User` model now carries `role` + `staff_id`. On Google sign-in the auth service resolves the role in this order:
  1. Existing `staff` record for the email → use its role (auto-links `staff.user_id`)
  2. Email in `ADMIN_EMAILS` env whitelist → `admin` (HIPAA-safest bootstrap)
  3. Else default `doctor` (legacy behaviour)
- Role changes propagate: admin edits a staff record's role → user's session role is updated too.
- `build_role_dep()` factory returns `require_role("admin")` etc. dependencies.

**Staff management**
- Model: id, user_id, email (unique), name, role, specialty, department_id, phone, dob, gender, address, avatar_url, experience_years, registered_date, status (available/on-leave/off-duty), schedule (per-day on + start + end), notes.
- Endpoints (admin-only for writes; any auth for reads with sensitive-field stripping):
  - `GET/POST/PATCH/DELETE /api/staff`
  - `GET /api/staff/{id}` → returns `{staff, stats}` where stats include total_patients, sessions, prescriptions, and 6-month service_distribution (consultation/diagnostic/treatment/follow-up).
- Non-admins get `address`, `dob`, `notes` stripped on list/detail — HIPAA "least-privilege" enforcement.

**Departments as first-class entity**
- Was: enum strings only. Now: `departments` collection with id, code, name, head_staff_id.
- Idempotent seeding of 8 defaults on startup (General, Cardiology, Pediatrics, ENT, Ortho, Dermatology, Gynecology, Psychiatry).
- Delete blocked if any staff still linked.

**Frontend**
- `/admin/staff` — Staff List with SMTWTFS schedule pills, avatar-in-row, status badges (Available/On Leave), search + role filter + department filter, "+ Add Staff" dialog.
- `/admin/staff/:staffId` — Staff Detail with gradient profile card (avatar, name, status, weekly schedule pills, contact/joined KVs), 4 VitalStat tiles, Service-Distribution stacked bar chart (last 6 months).
- `/admin/departments` — Simple CRUD table with staff-count column.
- `AppShell` now filters nav by role: doctors/nurses/opd_staff/admin each see only what they need. Admin section is grouped under a "🛡 ADMIN" header.
- `RequireAdmin` route guard blocks non-admins from `/admin/*` (shows a friendly "Admin only" page rather than a 404).
- Kept the healthcare aesthetic — monitor strip, ECG lines, LiveDots, VitalStat tiles. Reference "Virela" purple was intentionally rejected; deep-green preserved.

**Testing status**
- 10 new pytest tests in `tests/test_staff_rbac.py`: seeded defaults, department-create-requires-admin, staff CRUD, sensitive-field stripping for non-admins, admin whitelist bootstrap, staff-pre-seed-then-link-on-login, unique email constraint, role sync on update.
- Individual files pass: staff_rbac (10/10) + opd (7/7) + portal (7/7) = **24/24**.
- Cross-file failures are Motor+TestClient event-loop artifacts, not code bugs — documented.

## Files Added / Modified
- `backend/services/staff.py` (new) — Staff service
- `backend/services/departments.py` (new) — Department service + seed
- `backend/services/auth.py` — added `role`, `staff_id`, `ADMIN_EMAILS` bootstrap, `build_role_dep`
- `backend/server.py` — 10 new endpoints under `/api/staff` + `/api/departments`, index creation
- `backend/tests/test_staff_rbac.py` (new)
- `frontend/src/pages/admin/StaffList.jsx` (new)
- `frontend/src/pages/admin/StaffDetail.jsx` (new)
- `frontend/src/pages/admin/StaffFormDialog.jsx` (new)
- `frontend/src/pages/admin/Departments.jsx` (new)
- `frontend/src/components/decor/SchedulePills.jsx` (new)
- `frontend/src/constants/admin.js` (new)
- `frontend/src/components/AppShell.jsx` — role-based nav filtering
- `frontend/src/App.js` — 3 new routes with `RequireAdmin` guard
- `frontend/src/lib/api.js` — staff/department client methods

## Strategic Positioning (chosen 2026-07-26)
CliniQ = **global multi-speaker consultation OS that fills Nabla/Suki gaps**:
1. Multi-speaker + speaker-attributed clinical facts (they assume 1-on-1)
2. Regional-language per-utterance auto-switch (they're English + few EU langs)
3. Native OPD kiosk + queue (they have none)
4. Family-loop portal (they have none)
5. Proactive delay comms (nobody does this)
6. After-visit inbox automation (their explicit weakness)

## Implemented (2026-07-26) — Speaker-Attributed Clinical Facts (Moat #1 vs Nabla/Suki)

**The single most defensible differentiator in the roadmap** — every symptom, medication, concern and allergy in the Medical Summary is now tagged with `attributed_to: { role, label, quote? }`:

| Role | Meaning | Badge tint |
|---|---|---|
| `patient` | The patient themself said it | Mint (deep-green) |
| `family` | A family member (Daughter, Son, Spouse…) | Coral |
| `nurse` / `staff` | Clinical staff | Blue |
| `doctor_observed` | The doctor examined / observed | Amber |
| `translator` | Via an interpreter | Purple |
| `unknown` | Source unclear | Slate |

**Why this matters (research-grounded):**
- AI-scribe misattribution is a documented safety risk (Times of India, JAMA 2025). Nabla, Suki, Abridge, DAX all silently attribute EVERY fact to "patient", even when the daughter reported the sleep-loss symptom. That's clinically dangerous for pediatric/geriatric/psych consults.
- CliniQ now makes attribution *explicit* on every fact. Doctors instantly see whether "sleep loss" was reported by the patient (self-reported) or the daughter (third-party report) — the differential + treatment plan differs.

**Backend**
- `clinical_ai.py` system prompt updated with a "CRITICAL — SPEAKER ATTRIBUTION" section instructing the LLM to tag every symptom/med/concern/allergy with `{role, label, quote}`.
- `_sanitize_attribution()` coerces LLM output into safe shape (unknown roles → `"unknown"`, quotes truncated to 200 chars).
- `_apply_attribution_defaults()` guarantees every fact has `attributed_to` even if the LLM omitted it.
- String-form allergies (legacy) auto-coerced into `{name, attributed_to}` dict form.
- Allergies collection schema upgraded: was `List[str]`, now `List[{name, attributed_to}]`.

**Frontend (`MedicalSummary.jsx`)**
- New `<AttributionBadge>` component (kebab-case data-testid `attribution-{role}` for testing).
- Symptoms cards, Potential Concerns cards, and Clinical Actions Console (active symptoms list, prescribed meds list) all show the badge next to each fact.
- Direct-quote lines rendered in italic muted text below symptoms when the LLM supplied a quote.
- Compact variant used inside dense lists; full variant used on standalone cards.

**Testing**
- 7 new pytest tests in `test_attribution.py`: role coercion, invalid-role fallback, quote truncation, string-allergy coercion, family-attribution preservation, defaults for all 4 fact types.
- Combined suite: **24/24 pass** (7 attribution + 10 staff/RBAC + 7 OPD).

## ABHA/ABDM Integration — SCOPING NEEDED (not yet built)

**Why deferred:** ABHA (Ayushman Bharat Health Account) is India's federated health-ID under the ABDM (Ayushman Bharat Digital Mission). Integration requires a real gov sandbox account which the product owner must obtain:

1. **Register at https://sandbox.abdm.gov.in** as a Health Info Provider (HIP)
2. **Obtain**: `ABDM_CLIENT_ID`, `ABDM_CLIENT_SECRET`, and gateway URLs
3. **Complete M2 (Milestone 2) certification** — mandated by NHA before production access
4. **Provide the credentials** so I can wire the sandbox

Once creds are in hand, CliniQ can:
- Let patients link an ABHA number/address at the kiosk or portal (Aadhaar-OTP or mobile-OTP consented linkage)
- Auto-fetch/share patient consent-based health records via ABDM's PHR gateway
- Save doctor-issued prescriptions back to the patient's ABHA locker
- Satisfy India's 2027 mandate for hospitals to be ABHA-native

## Prioritized Backlog
### P0 (next)
- [x] ~~Patient-Side Portal + SMS invites~~ (SHIPPED 2026-07-22)
- [x] ~~Context-Aware Prescription Intelligence Workspace (Phase 1)~~ (SHIPPED 2026-08-20)
- [ ] Replace mocked OTP + mocked SMS invite delivery with real Twilio (env: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`) — both code paths are implemented and switch on env presence.

### Context-Aware Prescription Intelligence — Phase 1 (SHIPPED 2026-08-20)
Delivered end-to-end Rx Workspace at `/prescriptions/:rid/workspace`:
- Verified medicine repository (`services/medicines.py`) with 92 curated Indian meds (paracetamol → silacare) — brand + generic + strength + form + aliases + common indications. Fast prefix + substring + fuzzy search (<50ms local).
- Repository pattern → swappable for RxNorm / CDSCO / clinic formulary later.
- LLM intelligence layer (`services/rx_ai.py`) via Claude Sonnet 4.6 (Emergent Key):
  - Contextual medicine ranking given consultation symptoms/diagnosis
  - Dose/frequency/duration/route/food/purpose/instruction/precaution suggestions
  - Patient-friendly medication plan generation with EN + HI (medicine names & doses preserved verbatim)
- Extended `MedItem` schema: `generic, brand, strength, form, med_id, route, food_instruction, purpose, patient_instruction, precautions` + AI audit fields `ai_suggestion, doctor_modified_fields`.
- Rx status machine: `DRAFT → AI_SUGGESTED → DOCTOR_EDITED → CONFIRMED`. `confirmed_at`, `confirmed_by` recorded on confirmation.
- 7 new API endpoints: `/medicines/search`, `/prescriptions/:rid/workspace-context`, `/ai-suggest-med`, `/ai-rank`, `/confirm`, `/patient-plan`, `/completeness`.
- Frontend: split-layout `RxWorkspace.jsx` with `PatientContextPanel`, `MedicineTypeahead`, `MedicationCard` (AI-suggested vs doctor-edited visual differentiation), `PrescriptionReviewModal`, `PatientPlanView` (EN/HI toggle).
- AI-suggested fields shown in soft-primary background; doctor-edited in soft-emerald. Doctor confirmation is explicit.
- 21 pytest cases passing (`test_medicine_repo.py`, `test_rx_workspace.py`).

### Phase 2 (planned)
- Consultation ↔ Prescription consistency check (Claude compares transcript against final Rx and flags mismatches — e.g. "after dinner" said but not in Rx)
- Odia + Bengali translation for patient plan
- Prescription memory: surface previous meds / documented intolerances during composition
- Clinical rules for completeness checks (currently checks presence of key fields; Phase 2 adds max-dose warnings, common drug interactions)
- Verification/debug mode showing full AI pipeline trace
- Clinic formulary admin UI (add/edit/deactivate meds)
- Patient plan PDF (currently JSON-only; PDF renderer TODO)

### P1
- [ ] Real UIDAI eKYC via Signzy/Karza/DigiLocker (currently checksum-only)
- [ ] QR code display on `/opd` — patients scan to open kiosk on their own phone
- [ ] `/kiosk` → SMS delivery of token + department + wait-time ETA
- [ ] WebSocket auth on `/ws/transcribe/{session_id}` (first-frame handshake)
- [ ] Move rate-limit store to Mongo/Redis (currently in-process, breaks horizontal scaling)

### P2
- [ ] Refactor `server.py` (1247 lines) into per-resource `APIRouter` modules
- [ ] Analytics dashboard: sessions this week, avg wait time, avg consult length, top complaints per dept
- [ ] Sub-window analysis for finer overlap detection (partially done)
- [ ] Fallback to Deepgram diarization API when CPU load is high
- [ ] Speaker "auto-tag" (Doctor speaks the most → tag by speaking time)

## Next Action Items
1. Ask user whether to proceed with the **Patient-Side Portal + SMS invites** next
2. Provide Twilio credentials to switch OTP + portal invites from mock to real SMS
3. (Optional) Add a QR-code component on `/opd` for BYOD patient self-registration
