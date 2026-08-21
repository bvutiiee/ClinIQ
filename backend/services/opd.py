"""OPD (Outpatient Department) self-registration + queue management.

Creates a `patients` doc (via services.patients.get_or_create_patient) and
an `opd_registrations` doc holding a daily-sequential token number, the
verification signals (phone OTP, ID checksum, selfie liveness), and the
queue status.

The queue is scoped by (doctor_id | department | date). A registration
started with no doctor context is visible to all doctors for that
department — reception can then claim it.
"""
from __future__ import annotations

import os
import uuid
from datetime import datetime, timezone
from typing import Optional

from pymongo import ReturnDocument

from services import aadhaar as aadhaar_mod
from services.patients import get_or_create_patient


QUEUE_STATUSES = ("waiting", "called", "in-consult", "done", "skipped", "no-show")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.isoformat()


def today_str() -> str:
    return _now().strftime("%Y-%m-%d")


async def _next_token_number(db, date: str, department: Optional[str]) -> int:
    """Atomic per-day, per-department counter. Uses a dedicated `opd_counters`
    collection with an upsert+$inc pattern so concurrent kiosks get distinct
    numbers."""
    key = f"{date}::{(department or 'general').lower()}"
    doc = await db.opd_counters.find_one_and_update(
        {"key": key},
        {"$inc": {"n": 1}, "$setOnInsert": {"created_at": _iso(_now())}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
        projection={"n": 1},
    )
    return int(doc["n"])


async def create_registration(
    db,
    *,
    phone: str,
    id_type: str,
    id_number_raw: str,
    name: str,
    dob: Optional[str],
    gender: Optional[str],
    address: Optional[str],
    complaint: str,
    department: Optional[str],
    liveness_passed: bool,
    liveness_details: Optional[dict],
    doctor_id: Optional[str],
    doctor_name: Optional[str],
) -> dict:
    """Insert an OPD registration + link/create a patient doc. Returns the
    fully-persisted registration dict (safe to return to the client)."""

    id_ok, id_normalized = aadhaar_mod.validate(id_type, id_number_raw)
    id_last4 = aadhaar_mod.last4(id_normalized) if id_normalized else ""
    id_masked = aadhaar_mod.mask(id_type, id_normalized) if id_normalized else ""
    salt = os.environ.get("ID_HASH_SALT") or "cliniq-opd-mvp"
    id_hash = aadhaar_mod.stable_hash(id_normalized, salt) if id_normalized else ""

    # Reuse existing patient with same (doctor_id, id_hash) if any — else create
    patient = None
    if id_hash:
        patient = await db.patients.find_one(
            {"id_hash": id_hash, "doctor_id": doctor_id}, {"_id": 0}
        )
    if not patient:
        patient = await get_or_create_patient(db, name=name, doctor_id=doctor_id)
    if patient is not None and id_hash and not patient.get("id_hash"):
        await db.patients.update_one(
            {"id": patient["id"]},
            {"$set": {
                "id_hash": id_hash,
                "id_type": id_type,
                "id_last4": id_last4,
                "phone": phone,
                "dob": dob,
                "gender": gender,
                "address": address,
                "updated_at": _iso(_now()),
            }},
        )
        patient["id_hash"] = id_hash

    date = today_str()
    dep = (department or "general").strip().lower() or "general"
    token_number = await _next_token_number(db, date, dep)

    reg_id = f"opd_{uuid.uuid4().hex[:12]}"
    reg = {
        "id": reg_id,
        "date": date,
        "token_number": token_number,
        "token_display": f"{dep[:3].upper()}-{token_number:03d}",
        "phone": phone,
        "phone_verified": True,
        "id_type": id_type,
        "id_valid": bool(id_ok),
        "id_last4": id_last4,
        "id_masked": id_masked,
        "id_hash": id_hash,
        "name": name.strip(),
        "dob": dob,
        "gender": gender,
        "address": address,
        "complaint": complaint.strip(),
        "department": dep,
        "liveness_passed": bool(liveness_passed),
        "liveness_details": liveness_details or {},
        "patient_id": patient["id"] if patient else None,
        "doctor_id": doctor_id,
        "doctor_name": doctor_name,
        "status": "waiting",
        "created_at": _iso(_now()),
        "updated_at": _iso(_now()),
        "called_at": None,
        "done_at": None,
        "session_id": None,
    }
    await db.opd_registrations.insert_one(dict(reg))
    return reg


async def list_queue(
    db,
    *,
    doctor_id: Optional[str],
    date: Optional[str] = None,
    department: Optional[str] = None,
    status: Optional[str] = None,
    limit: int = 200,
) -> list:
    q: dict = {"date": date or today_str()}
    if doctor_id:
        # Show doctor's own AND unassigned entries for the same department
        q["$or"] = [{"doctor_id": doctor_id}, {"doctor_id": None}]
    if department:
        q["department"] = department.lower()
    if status:
        q["status"] = status
    cur = db.opd_registrations.find(q, {"_id": 0}).sort(
        [("status", 1), ("token_number", 1)]
    ).limit(limit)
    return [doc async for doc in cur]


async def update_status(
    db,
    *,
    registration_id: str,
    status: str,
    doctor_id: Optional[str],
    session_id: Optional[str] = None,
) -> Optional[dict]:
    if status not in QUEUE_STATUSES:
        return None
    patch: dict = {"status": status, "updated_at": _iso(_now())}
    if status == "called":
        patch["called_at"] = _iso(_now())
        if doctor_id:
            patch["doctor_id"] = doctor_id
    if status in ("done", "skipped", "no-show"):
        patch["done_at"] = _iso(_now())
    if session_id:
        patch["session_id"] = session_id
    doc = await db.opd_registrations.find_one_and_update(
        {"id": registration_id},
        {"$set": patch},
        return_document=ReturnDocument.AFTER,
        projection={"_id": 0},
    )
    return doc


async def get_registration(db, registration_id: str) -> Optional[dict]:
    return await db.opd_registrations.find_one({"id": registration_id}, {"_id": 0})


async def stats_for_date(db, *, date: Optional[str], doctor_id: Optional[str]) -> dict:
    q: dict = {"date": date or today_str()}
    if doctor_id:
        q["$or"] = [{"doctor_id": doctor_id}, {"doctor_id": None}]
    pipe = [
        {"$match": q},
        {"$group": {"_id": "$status", "n": {"$sum": 1}}},
    ]
    out = {s: 0 for s in QUEUE_STATUSES}
    async for row in db.opd_registrations.aggregate(pipe):
        out[row["_id"]] = int(row["n"])
    out["total"] = sum(out.values())
    return out
