"""Departments (Cardiology, ENT, Pediatrics…) as a first-class entity.

Historically CliniQ tracked department only as an enum string on kiosk
registrations. This service promotes it to a proper `departments` collection
so it can hold head-of-department, phone extensions, and capacity metadata,
and so foreign keys (`staff.department_id`, `opd_registrations.department`)
converge on one source of truth.
"""
from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from typing import Optional

from pymongo import ReturnDocument


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.isoformat()


def _slug(name: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "-", (name or "").strip().lower()).strip("-")
    return s or "dept"


DEFAULT_DEPARTMENTS = [
    {"code": "general",      "name": "General Medicine"},
    {"code": "cardiology",   "name": "Cardiology"},
    {"code": "pediatrics",   "name": "Pediatrics"},
    {"code": "ortho",        "name": "Orthopedics"},
    {"code": "ent",          "name": "ENT"},
    {"code": "dermatology",  "name": "Dermatology"},
    {"code": "gynecology",   "name": "Gynecology"},
    {"code": "psychiatry",   "name": "Psychiatry"},
]


async def seed_defaults(db) -> int:
    """Idempotent — inserts the default departments if none exist."""
    have = await db.departments.count_documents({})
    if have > 0:
        return 0
    docs = []
    for d in DEFAULT_DEPARTMENTS:
        docs.append({
            "id": f"dep_{uuid.uuid4().hex[:10]}",
            "code": d["code"],
            "name": d["name"],
            "head_staff_id": None,
            "description": None,
            "created_at": _iso(_now()),
            "updated_at": _iso(_now()),
        })
    if docs:
        await db.departments.insert_many(docs)
    return len(docs)


async def create_department(db, payload: dict) -> dict:
    name = (payload.get("name") or "").strip()
    if not name:
        raise ValueError("name is required")
    code = (payload.get("code") or _slug(name)).strip().lower()
    if await db.departments.find_one({"code": code}, {"_id": 1}):
        raise ValueError("department code already exists")
    doc = {
        "id": f"dep_{uuid.uuid4().hex[:10]}",
        "code": code, "name": name,
        "head_staff_id": payload.get("head_staff_id"),
        "description": payload.get("description"),
        "created_at": _iso(_now()),
        "updated_at": _iso(_now()),
    }
    await db.departments.insert_one(dict(doc))
    return doc


async def update_department(db, dep_id: str, patch: dict) -> Optional[dict]:
    allowed = {"name", "head_staff_id", "description"}
    clean = {k: v for k, v in patch.items() if k in allowed}
    if not clean:
        return await db.departments.find_one({"id": dep_id}, {"_id": 0})
    clean["updated_at"] = _iso(_now())
    return await db.departments.find_one_and_update(
        {"id": dep_id}, {"$set": clean},
        return_document=ReturnDocument.AFTER, projection={"_id": 0},
    )


async def delete_department(db, dep_id: str) -> bool:
    linked = await db.staff.count_documents({"department_id": dep_id})
    if linked > 0:
        raise ValueError(f"cannot delete — {linked} staff still linked")
    r = await db.departments.delete_one({"id": dep_id})
    return r.deleted_count > 0


async def list_departments(db) -> list:
    cur = db.departments.find({}, {"_id": 0}).sort("name", 1)
    return [d async for d in cur]


async def get_department(db, dep_id: str) -> Optional[dict]:
    return await db.departments.find_one({"id": dep_id}, {"_id": 0})
