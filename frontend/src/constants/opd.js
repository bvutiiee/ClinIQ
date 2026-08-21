// Constants shared across the kiosk registration wizard.

export const DEPARTMENTS = [
  { value: "general",     label: "General Medicine" },
  { value: "cardiology",  label: "Cardiology" },
  { value: "pediatrics",  label: "Pediatrics" },
  { value: "ortho",       label: "Orthopedics" },
  { value: "ent",         label: "ENT" },
  { value: "dermatology", label: "Dermatology" },
  { value: "gynecology",  label: "Gynecology" },
  { value: "psychiatry",  label: "Psychiatry" },
];

export const ID_TYPES = [
  { value: "aadhaar",  label: "Aadhaar Card",   placeholder: "1234 5678 9012", hint: "12 digits (Verhoeff-verified)" },
  { value: "passport", label: "Passport",       placeholder: "A1234567",       hint: "1 letter + 7 digits" },
  { value: "voter",    label: "Voter ID (EPIC)", placeholder: "ABC1234567",     hint: "3 letters + 7 digits" },
];

export const GENDERS = [
  { value: "male",   label: "Male" },
  { value: "female", label: "Female" },
  { value: "other",  label: "Other / Prefer not to say" },
];

// Test-IDs (kebab-case) — every interactive element must reference one.
export const KIOSK_TIDS = {
  landingStart:        "kiosk-landing-start",
  idleReset:           "kiosk-idle-reset-badge",
  progressBar:         "kiosk-progress-bar",
  // Phone step
  phoneInput:          "kiosk-phone-input",
  phoneSendOtp:        "kiosk-phone-send-otp",
  phoneResendOtp:      "kiosk-phone-resend-otp",
  phoneOtpInput:       "kiosk-phone-otp-input",
  phoneVerifyOtp:      "kiosk-phone-verify-otp",
  phoneDevHint:        "kiosk-phone-dev-hint",
  // Identity step
  idTypeSelect:        "kiosk-id-type-select",
  idNumberInput:       "kiosk-id-number-input",
  idNextBtn:           "kiosk-id-next-btn",
  // Selfie step
  selfieStart:         "kiosk-selfie-start",
  selfieVideo:         "kiosk-selfie-video",
  selfieStatus:        "kiosk-selfie-status",
  selfieRetry:         "kiosk-selfie-retry",
  selfieNext:          "kiosk-selfie-next",
  selfieSkip:          "kiosk-selfie-skip",  // debug/dev fallback
  // Demographics
  demoNameInput:       "kiosk-demo-name",
  demoDobInput:        "kiosk-demo-dob",
  demoGenderSelect:    "kiosk-demo-gender",
  demoAddressInput:    "kiosk-demo-address",
  demoNextBtn:         "kiosk-demo-next",
  // Complaint
  complaintInput:      "kiosk-complaint-input",
  complaintDeptSelect: "kiosk-complaint-dept",
  complaintSubmit:     "kiosk-complaint-submit",
  // Confirmation
  tokenNumber:         "kiosk-token-number",
  tokenDone:           "kiosk-token-done",
  // Back / restart
  stepBackBtn:         "kiosk-step-back",
  restartBtn:          "kiosk-restart",
};

export const OPD_TIDS = {
  queueTable:          "opd-queue-table",
  queueRow:            "opd-queue-row",
  refreshBtn:          "opd-queue-refresh",
  callBtn:             "opd-queue-call",
  startBtn:            "opd-queue-start-consult",
  doneBtn:             "opd-queue-mark-done",
  skipBtn:             "opd-queue-skip",
  statsWaiting:        "opd-stats-waiting",
  statsInConsult:      "opd-stats-inconsult",
  statsDone:           "opd-stats-done",
  filterDept:          "opd-filter-dept",
  filterStatus:        "opd-filter-status",
};
