"""Patients as a first-class collection.

Per (doctor_id, slug) → one persistent patient doc with a stable UUID
`patient_id`. Sessions, prescriptions, and voice profiles reference it.

`patient_key` (slug) is preserved on every doc for readable URLs and
backward compat with the pre-migration API.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Optional


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def patient_key_from_name(name: Optional[str]) -> Optional[str]:
    """Legacy slug — kept identical to server.patient_key for consistency."""
    if not name:
        return None
    slug = "".join(ch if ch.isalnum() else "-" for ch in name.strip().lower())
    while "--" in slug:
        slug = slug.replace("--", "-")
    return slug.strip("-") or None


async def get_or_create_patient(db, *, name: Optional[str], doctor_id: Optional[str]) -> Optional[dict]:
    """Return `{id, doctor_id, name, key}` — creates the doc atomically if new.
    Returns None if `name` is falsy (anonymous sessions are supported)."""
    key = patient_key_from_name(name)
    if not key:
        return None
    q = {"doctor_id": doctor_id, "key": key}
    existing = await db.patients.find_one(q, {"_id": 0})
    if existing:
        return existing
    pid = f"pt_{uuid.uuid4().hex[:12]}"
    doc = {
        "id": pid,
        "doctor_id": doctor_id,
        "name": name.strip(),
        "key": key,
        "created_at": now_iso(),
        "updated_at": now_iso(),
    }
    try:
        await db.patients.insert_one(dict(doc))
    except Exception:
        # Race: another concurrent insert won → re-read
        existing = await db.patients.find_one(q, {"_id": 0})
        if existing:
            return existing
        raise
    return doc


async def resolve_patient(
    db,
    *,
    patient_id: Optional[str] = None,
    patient_key: Optional[str] = None,
    doctor_id: Optional[str] = None,
) -> Optional[dict]:
    """Find a patient by id (preferred) or by slug within a doctor's scope."""
    if patient_id:
        p = await db.patients.find_one({"id": patient_id}, {"_id": 0})
        if p:
            return p
    if patient_key:
        q = {"key": patient_key}
        if doctor_id:
            q["doctor_id"] = doctor_id
        p = await db.patients.find_one(q, {"_id": 0})
        return p
    return None


async def migrate_backfill(db) -> dict:
    """One-shot: for every distinct (doctor_id, patient_key) in the sessions
    collection, ensure a `patients` doc exists, then stamp patient_id back
    onto sessions, prescriptions and voice_profiles docs."""
    created = 0
    stamped_sessions = 0
    stamped_rx = 0
    stamped_vp = 0

    # 1) Enumerate distinct (doctor_id, patient_key) pairs across sessions
    pipeline = [
        {"$match": {"patient_key": {"$ne": None}}},
        {"$group": {
            "_id": {"doctor_id": "$doctor_id", "key": "$patient_key"},
            "name": {"$first": "$patient_name"},
        }},
    ]
    async for row in db.sessions.aggregate(pipeline):
        did = row["_id"].get("doctor_id")
        key = row["_id"].get("key")
        name = row.get("name")
        if not key:
            continue
        existing = await db.patients.find_one({"doctor_id": did, "key": key}, {"_id": 0})
        if existing:
            pid = existing["id"]
        else:
            pid = f"pt_{uuid.uuid4().hex[:12]}"
            await db.patients.insert_one({
                "id": pid,
                "doctor_id": did,
                "name": (name or key.replace("-", " ").title()).strip(),
                "key": key,
                "created_at": now_iso(),
                "updated_at": now_iso(),
            })
            created += 1

        # Stamp back
        r1 = await db.sessions.update_many(
            {"patient_key": key, "doctor_id": did, "patient_id": {"$exists": False}},
            {"$set": {"patient_id": pid}},
        )
        stamped_sessions += r1.modified_count

        r2 = await db.prescriptions.update_many(
            {"patient_key": key, "doctor_id": did, "patient_id": {"$exists": False}},
            {"$set": {"patient_id": pid}},
        )
        stamped_rx += r2.modified_count

    # 2) Voice profiles → link via source_session_id
    async for vp in db.voice_profiles.find({"patient_id": {"$exists": False}}, {"_id": 0}):
        sid = vp.get("source_session_id")
        if not sid:
            continue
        s = await db.sessions.find_one({"id": sid}, {"patient_id": 1})
        if s and s.get("patient_id"):
            await db.voice_profiles.update_one(
                {"id": vp["id"]},
                {"$set": {"patient_id": s["patient_id"]}},
            )
            stamped_vp += 1

    return {
        "patients_created": created,
        "sessions_stamped": stamped_sessions,
        "prescriptions_stamped": stamped_rx,
        "voice_profiles_stamped": stamped_vp,
    }
