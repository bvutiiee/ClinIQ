"""Staff (doctor / nurse / receptionist / admin) directory service.

Stored in the `staff` collection. A staff record may exist BEFORE the user
signs in — an admin pre-adds them by email, and on first Google login the
auth layer links `staff.user_id` → `users.user_id` automatically.

Weekly schedule shape:
    {
      "mon": {"on": true,  "start": "09:00", "end": "17:00"},
      "tue": {"on": true,  "start": "09:00", "end": "17:00"},
      ...
      "sun": {"on": false, "start": null,    "end": null}
    }
"""
from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from typing import Optional

from pymongo import ReturnDocument


VALID_ROLES = ("admin", "opd_staff", "doctor", "nurse", "patient")
VALID_STATUSES = ("available", "on-leave", "off-duty")
WEEK_KEYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.isoformat()


def default_schedule() -> dict:
    return {
        d: {"on": d not in ("sat", "sun"), "start": "09:00", "end": "17:00"}
        for d in WEEK_KEYS
    }


def _sanitize_schedule(raw: Optional[dict]) -> dict:
    """Coerce a client-supplied schedule into a safe canonical shape."""
    out = default_schedule()
    if not raw:
        return out
    for d in WEEK_KEYS:
        entry = raw.get(d)
        if not isinstance(entry, dict):
            continue
        on = bool(entry.get("on", out[d]["on"]))
        start = entry.get("start") or out[d]["start"]
        end = entry.get("end") or out[d]["end"]
        # very loose HH:MM validation — drop noise
        if not re.match(r"^\d{2}:\d{2}$", str(start)):
            start = out[d]["start"]
        if not re.match(r"^\d{2}:\d{2}$", str(end)):
            end = out[d]["end"]
        out[d] = {"on": on, "start": start if on else None, "end": end if on else None}
    return out


async def create_staff(db, *, payload: dict, created_by: Optional[str] = None) -> dict:
    email = (payload.get("email") or "").strip().lower()
    name = (payload.get("name") or "").strip()
    role = (payload.get("role") or "doctor").strip().lower()
    if role not in VALID_ROLES:
        raise ValueError(f"invalid role: {role}")
    if not name:
        raise ValueError("name is required")
    if not email:
        raise ValueError("email is required")
    if await db.staff.find_one({"email": email}, {"_id": 1}):
        raise ValueError("a staff record already exists for this email")

    sid = f"stf_{uuid.uuid4().hex[:12]}"
    doc = {
        "id": sid,
        "user_id": None,   # linked on first Google login
        "email": email,
        "name": name,
        "role": role,
        "specialty": (payload.get("specialty") or "").strip() or None,
        "department_id": payload.get("department_id"),
        "phone": (payload.get("phone") or "").strip() or None,
        "dob": payload.get("dob"),
        "gender": payload.get("gender"),
        "address": payload.get("address"),
        "avatar_url": payload.get("avatar_url"),
        "experience_years": payload.get("experience_years"),
        "registered_date": payload.get("registered_date") or _iso(_now()),
        "status": (payload.get("status") or "available"),
        "schedule": _sanitize_schedule(payload.get("schedule")),
        "notes": payload.get("notes"),
        "created_at": _iso(_now()),
        "updated_at": _iso(_now()),
        "created_by": created_by,
    }
    if doc["status"] not in VALID_STATUSES:
        doc["status"] = "available"

    await db.staff.insert_one(dict(doc))
    return doc


async def update_staff(db, staff_id: str, patch: dict) -> Optional[dict]:
    allowed = {
        "name", "role", "specialty", "department_id", "phone", "dob", "gender",
        "address", "avatar_url", "experience_years", "status", "schedule", "notes",
    }
    clean = {k: v for k, v in patch.items() if k in allowed}
    if "role" in clean and clean["role"] not in VALID_ROLES:
        raise ValueError(f"invalid role: {clean['role']}")
    if "status" in clean and clean["status"] not in VALID_STATUSES:
        raise ValueError(f"invalid status: {clean['status']}")
    if "schedule" in clean:
        clean["schedule"] = _sanitize_schedule(clean["schedule"])
    clean["updated_at"] = _iso(_now())
    doc = await db.staff.find_one_and_update(
        {"id": staff_id}, {"$set": clean},
        return_document=ReturnDocument.AFTER, projection={"_id": 0},
    )
    # Keep user role in sync
    if doc and "role" in clean and doc.get("user_id"):
        await db.users.update_one(
            {"user_id": doc["user_id"]}, {"$set": {"role": clean["role"]}}
        )
    return doc


async def delete_staff(db, staff_id: str) -> bool:
    r = await db.staff.delete_one({"id": staff_id})
    return r.deleted_count > 0


async def get_staff(db, staff_id: str) -> Optional[dict]:
    return await db.staff.find_one({"id": staff_id}, {"_id": 0})


async def list_staff(
    db, *, role: Optional[str] = None, department_id: Optional[str] = None,
    status: Optional[str] = None, query: Optional[str] = None,
    limit: int = 200, skip: int = 0,
) -> tuple[list, int]:
    q: dict = {}
    if role: q["role"] = role
    if department_id: q["department_id"] = department_id
    if status: q["status"] = status
    if query:
        q["$or"] = [
            {"name":  {"$regex": re.escape(query), "$options": "i"}},
            {"email": {"$regex": re.escape(query), "$options": "i"}},
            {"specialty": {"$regex": re.escape(query), "$options": "i"}},
        ]
    total = await db.staff.count_documents(q)
    cur = db.staff.find(q, {"_id": 0}).sort("registered_date", -1).skip(skip).limit(limit)
    items = [d async for d in cur]
    return items, total


# --- Stats for the Staff-Detail 4-card header ---------------------------------
async def compute_stats(db, staff: dict) -> dict:
    """Sessions/patients/prescriptions tied to this staff member.
    Uses `doctor_id == staff.user_id` (once linked) OR by email as fallback."""
    user_id = staff.get("user_id")

    q_session = {"doctor_id": user_id} if user_id else {"doctor_email": staff["email"]}
    q_rx      = {"doctor_id": user_id} if user_id else {}
    unique_patients = 0
    sessions_count  = 0
    if user_id:
        sessions = await db.sessions.find(q_session, {"patient_id": 1, "_id": 0}).to_list(2000)
        sessions_count  = len(sessions)
        unique_patients = len({s.get("patient_id") for s in sessions if s.get("patient_id")})
    rx_count = 0
    if user_id:
        rx_count = await db.prescriptions.count_documents(q_rx)

    # Service-distribution: bucket last 6 months of sessions into
    # {consultation, diagnostic, treatment, follow-up} — infer from clinical.tags
    from datetime import timedelta
    from collections import defaultdict
    months = defaultdict(lambda: {"consultation": 0, "diagnostic": 0, "treatment": 0, "follow_up": 0})
    if user_id:
        cutoff = _now() - timedelta(days=180)
        pipe = [
            {"$match": {**q_session, "created_at": {"$gte": _iso(cutoff)}}},
            {"$project": {"_id": 0, "created_at": 1, "clinical": 1}},
        ]
        async for s in db.sessions.aggregate(pipe):
            try:
                dt = datetime.fromisoformat(s["created_at"])
            except Exception:
                continue
            key = dt.strftime("%Y-%m")
            tags = ((s.get("clinical") or {}).get("tags") or [])
            bucket = "consultation"
            if any(t in tags for t in ("follow-up", "follow_up", "review")): bucket = "follow_up"
            elif any(t in tags for t in ("diagnostic", "test", "lab")):       bucket = "diagnostic"
            elif any(t in tags for t in ("treatment", "procedure")):          bucket = "treatment"
            months[key][bucket] += 1

    return {
        "total_patients": unique_patients,
        "sessions": sessions_count,
        "prescriptions": rx_count,
        "service_distribution": [
            {"month": k, **v} for k, v in sorted(months.items())
        ],
    }
