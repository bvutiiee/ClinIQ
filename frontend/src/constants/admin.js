export const ADMIN_TIDS = {
  // Staff list
  staffListRoot:    "admin-staff-list-root",
  staffAddBtn:      "admin-staff-add-btn",
  staffSearch:      "admin-staff-search",
  staffFilterRole:  "admin-staff-filter-role",
  staffFilterDept:  "admin-staff-filter-dept",
  staffRow:         "admin-staff-row",
  staffOpenDetail:  "admin-staff-open-detail",
  // Add/edit dialog
  staffDialog:      "admin-staff-dialog",
  staffFormName:    "admin-staff-form-name",
  staffFormEmail:   "admin-staff-form-email",
  staffFormRole:    "admin-staff-form-role",
  staffFormSpec:    "admin-staff-form-specialty",
  staffFormDept:    "admin-staff-form-dept",
  staffFormPhone:   "admin-staff-form-phone",
  staffFormExp:     "admin-staff-form-experience",
  staffFormSubmit:  "admin-staff-form-submit",
  // Detail
  staffDetailRoot:  "admin-staff-detail-root",
  staffDetailEdit:  "admin-staff-detail-edit",
  staffDetailDelete:"admin-staff-detail-delete",
  // Departments
  deptListRoot:     "admin-dept-list-root",
  deptAddBtn:       "admin-dept-add-btn",
  deptRow:          "admin-dept-row",
};

export const ROLES = [
  { value: "doctor",    label: "Doctor" },
  { value: "nurse",     label: "Nurse" },
  { value: "opd_staff", label: "OPD Staff" },
  { value: "admin",     label: "Admin" },
];

export const STATUSES = [
  { value: "available", label: "Available", tone: "emerald" },
  { value: "on-leave",  label: "On Leave",  tone: "red" },
  { value: "off-duty",  label: "Off Duty",  tone: "slate" },
];

export const WEEK_DAYS = [
  { key: "sun", short: "S" }, { key: "mon", short: "M" }, { key: "tue", short: "T" },
  { key: "wed", short: "W" }, { key: "thu", short: "T" }, { key: "fri", short: "F" },
  { key: "sat", short: "S" },
];
