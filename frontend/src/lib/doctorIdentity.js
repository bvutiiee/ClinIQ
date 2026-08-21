/**
 * Lightweight per-browser doctor identity backed by localStorage.
 * Auth-ready: when real auth is added later, replace `getIdentity` to read
 * from the auth session instead — the rest of the app already sends
 * X-Doctor-Id / X-Doctor-Name headers on every request.
 */
const KEY = "cliniq_doctor_v1";

export function getIdentity() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (!p?.id) return null;
    return p;
  } catch {
    return null;
  }
}

export function setIdentity(id, name) {
  if (!id) {
    localStorage.removeItem(KEY);
    window.dispatchEvent(new CustomEvent("cliniq:identity-changed"));
    return;
  }
  localStorage.setItem(KEY, JSON.stringify({ id, name: name || "Attending Physician" }));
  window.dispatchEvent(new CustomEvent("cliniq:identity-changed"));
}

export function clearIdentity() {
  localStorage.removeItem(KEY);
  window.dispatchEvent(new CustomEvent("cliniq:identity-changed"));
}

export function slugifyDoctorId(name) {
  return String(name || "").trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
}
