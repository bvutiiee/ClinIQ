"""Emergent Google Auth helpers for CliniQ.

Exchanges the `session_id` fragment from an Emergent auth redirect for a
persistent `session_token`, persists the user + session in MongoDB, and
provides FastAPI dependencies that resolve the current user from either an
httpOnly cookie or an `Authorization: Bearer <token>` header.
"""
from __future__ import annotations

import logging
import os
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx
from fastapi import Cookie, HTTPException, Request
from pydantic import BaseModel

log = logging.getLogger("cliniq.auth")

EMERGENT_SESSION_DATA_URL = (
    "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data"
)
SESSION_TTL_DAYS = 7
COOKIE_NAME = "session_token"


class User(BaseModel):
    user_id: str
    email: str
    name: str
    picture: Optional[str] = None
    role: str = "doctor"                 # admin | opd_staff | doctor | nurse | patient
    staff_id: Optional[str] = None        # link to staff record


ADMIN_ROLE = "admin"
OPD_STAFF_ROLE = "opd_staff"
DOCTOR_ROLE = "doctor"
NURSE_ROLE = "nurse"
PATIENT_ROLE = "patient"
VALID_ROLES = (ADMIN_ROLE, OPD_STAFF_ROLE, DOCTOR_ROLE, NURSE_ROLE, PATIENT_ROLE)


def _admin_whitelist() -> set[str]:
    """Parse ADMIN_EMAILS env: comma-separated, case-insensitive."""
    raw = os.environ.get("ADMIN_EMAILS", "")
    return {e.strip().lower() for e in raw.split(",") if e.strip()}


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def cookie_kwargs() -> dict:
    """Cookie params — httpOnly, secure, sameSite=None (per playbook)."""
    return {
        "httponly": True,
        "secure": True,
        "samesite": "none",
        "path": "/",
        "max_age": SESSION_TTL_DAYS * 24 * 60 * 60,
    }


async def exchange_session_id(session_id: str) -> dict:
    """Call Emergent auth to trade a one-time session_id for a persistent user + token."""
    if not session_id or not session_id.strip():
        raise HTTPException(400, "session_id required")
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            r = await client.get(
                EMERGENT_SESSION_DATA_URL,
                headers={"X-Session-ID": session_id},
            )
    except httpx.HTTPError as e:
        log.warning("emergent auth call failed: %s", e)
        raise HTTPException(502, "auth provider unreachable")
    if r.status_code != 200:
        log.info("emergent auth rejected session_id (status=%s)", r.status_code)
        raise HTTPException(401, "invalid session_id")
    data = r.json()
    for k in ("email", "name", "session_token"):
        if not data.get(k):
            raise HTTPException(502, "auth provider returned incomplete payload")
    return data


async def upsert_user_and_session(db, provider_payload: dict) -> tuple[User, str, datetime]:
    """Create/update the user by email, then store a fresh session row.

    Role assignment: on first sign-in we look up the caller in `staff` (if a
    receptionist/nurse/doctor has been pre-added). If not found, and the email
    is in ADMIN_EMAILS, we auto-provision as admin. Otherwise a fresh account
    lands as `doctor` (the historical default for CliniQ)."""
    email = provider_payload["email"].lower().strip()
    session_token = provider_payload["session_token"]
    name = provider_payload.get("name") or email
    picture = provider_payload.get("picture")

    # Look up staff record by email (may exist even before first login)
    staff_doc = await db.staff.find_one({"email": email}, {"_id": 0})
    staff_id = staff_doc["id"] if staff_doc else None
    admin_ok = email in _admin_whitelist()

    if staff_doc and staff_doc.get("role") in VALID_ROLES:
        role = staff_doc["role"]
    elif admin_ok:
        role = ADMIN_ROLE
    else:
        role = DOCTOR_ROLE

    existing = await db.users.find_one({"email": email}, {"_id": 0})
    if existing:
        user_id = existing["user_id"]
        # If the admin whitelist gained this email post-account, promote them
        new_role = existing.get("role", role)
        if admin_ok and new_role != ADMIN_ROLE:
            new_role = ADMIN_ROLE
        elif staff_doc and staff_doc.get("role") in VALID_ROLES:
            new_role = staff_doc["role"]
        await db.users.update_one(
            {"user_id": user_id},
            {"$set": {
                "name": name, "picture": picture,
                "role": new_role, "staff_id": staff_id,
                "last_login_at": _utc_now().isoformat(),
            }},
        )
        role = new_role
    else:
        user_id = f"user_{uuid.uuid4().hex[:12]}"
        await db.users.insert_one({
            "user_id": user_id,
            "email": email, "name": name, "picture": picture,
            "role": role, "staff_id": staff_id,
            "created_at": _utc_now().isoformat(),
            "last_login_at": _utc_now().isoformat(),
        })

    # If staff record exists but not yet linked to this user_id, backfill
    if staff_doc and staff_doc.get("user_id") != user_id:
        await db.staff.update_one(
            {"id": staff_doc["id"]},
            {"$set": {"user_id": user_id}},
        )

    expires_at = _utc_now() + timedelta(days=SESSION_TTL_DAYS)
    await db.user_sessions.insert_one({
        "session_token": session_token,
        "user_id": user_id,
        "created_at": _utc_now(),
        "expires_at": expires_at,
    })
    user = User(
        user_id=user_id, email=email, name=name, picture=picture,
        role=role, staff_id=staff_id,
    )
    return user, session_token, expires_at


def _bearer_from_request(request: Request) -> Optional[str]:
    """Extract Bearer token from Authorization header. Public helper."""
    auth = request.headers.get("authorization") or request.headers.get("Authorization")
    if not auth:
        return None
    parts = auth.split(None, 1)
    if len(parts) == 2 and parts[0].lower() == "bearer" and parts[1].strip():
        return parts[1].strip()
    return None


# Public alias (avoid leaky underscore-import from server.py)
bearer_from_request = _bearer_from_request


async def _resolve_user(db, token: Optional[str]) -> Optional[User]:
    if not token:
        return None
    sess = await db.user_sessions.find_one({"session_token": token}, {"_id": 0})
    if not sess:
        return None
    expires_at = sess.get("expires_at")
    if isinstance(expires_at, str):
        try:
            expires_at = datetime.fromisoformat(expires_at)
        except ValueError:
            return None
    if expires_at is None:
        return None
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < _utc_now():
        return None
    user_doc = await db.users.find_one({"user_id": sess["user_id"]}, {"_id": 0})
    if not user_doc:
        return None
    return User(
        user_id=user_doc["user_id"], email=user_doc["email"],
        name=user_doc["name"], picture=user_doc.get("picture"),
        role=user_doc.get("role", DOCTOR_ROLE),
        staff_id=user_doc.get("staff_id"),
    )


def build_role_dep(db, require_user_dep):
    """Factory: returns `require_role(*allowed)` FastAPI dependency."""
    from fastapi import Depends

    def require_role(*allowed_roles: str):
        async def _dep(user: User = Depends(require_user_dep)) -> User:
            if user.role not in allowed_roles:
                raise HTTPException(403, f"role '{user.role}' not permitted")
            return user
        return _dep
    return require_role


def build_deps(db):
    """Factory that returns FastAPI dependencies bound to a specific Motor db."""
    async def optional_user(
        request: Request,
        session_token: Optional[str] = Cookie(default=None),
    ) -> Optional[User]:
        token = session_token or _bearer_from_request(request)
        return await _resolve_user(db, token)

    async def require_user(
        request: Request,
        session_token: Optional[str] = Cookie(default=None),
    ) -> User:
        token = session_token or _bearer_from_request(request)
        user = await _resolve_user(db, token)
        if not user:
            raise HTTPException(401, "authentication required")
        return user

    async def maybe_gate_write(
        request: Request,
        session_token: Optional[str] = Cookie(default=None),
    ) -> Optional[User]:
        """Soft-gate: enforce auth only when AUTH_REQUIRED env var is truthy.
        Otherwise returns the user if present, else None (public mode)."""
        token = session_token or _bearer_from_request(request)
        user = await _resolve_user(db, token)
        if user:
            return user
        if str(os.environ.get("AUTH_REQUIRED", "false")).lower() in ("1", "true", "yes"):
            raise HTTPException(401, "authentication required")
        return None

    return optional_user, require_user, maybe_gate_write
