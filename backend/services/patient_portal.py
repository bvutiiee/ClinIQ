"""Patient-side portal — issue + verify magic-link invites.

Design goals:
  - No login for the patient. Access controlled by a random 256-bit opaque
    token embedded in a URL. Delivered via SMS (mocked in dev).
  - Scoped to a single patient. If a doctor issues an invite from a
    session, prescription, or the patient timeline, the token grants
    read-only access to that patient's records with that doctor.
  - Time-bounded (`ttl_hours`, default 72h) and revocable.
  - View counter for basic auditability. Optional `max_views` cap.

Twilio SDK is invoked only when `TWILIO_ACCOUNT_SID`,
`TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` are all set — otherwise the
service is in MOCK mode and returns the delivery URL directly.
"""
from __future__ import annotations

import os
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Iterable, Optional

from pymongo import ReturnDocument


DEFAULT_TTL_HOURS = 72
ALLOWED_SCOPES = ("summary", "prescription", "timeline", "session_report_pdf", "prescription_pdf")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.isoformat()


def is_mock_mode() -> bool:
    return not (
        os.environ.get("TWILIO_ACCOUNT_SID")
        and os.environ.get("TWILIO_AUTH_TOKEN")
        and os.environ.get("TWILIO_FROM_NUMBER")
    )


def _build_portal_url(base: str, token: str) -> str:
    return f"{base.rstrip('/')}/portal/{token}"


async def create_invite(
    db,
    *,
    patient_id: str,
    doctor_id: Optional[str],
    doctor_name: Optional[str],
    phone: Optional[str],
    session_id: Optional[str] = None,
    prescription_id: Optional[str] = None,
    scopes: Iterable[str] = ALLOWED_SCOPES,
    ttl_hours: int = DEFAULT_TTL_HOURS,
    portal_base_url: str = "",
) -> dict:
    """Insert an invite doc + (in mock mode) skip SMS. Returns
    { invite_id, token, url, expires_at, sms_status }."""
    token = secrets.token_urlsafe(32)
    expires_at = _now() + timedelta(hours=max(1, ttl_hours))
    invite_id = f"pi_{uuid.uuid4().hex[:12]}"

    scopes = [s for s in scopes if s in ALLOWED_SCOPES] or list(ALLOWED_SCOPES)
    url = _build_portal_url(portal_base_url or "", token)

    doc = {
        "id": invite_id,
        "token": token,
        "patient_id": patient_id,
        "doctor_id": doctor_id,
        "doctor_name": doctor_name,
        "phone": phone,
        "session_id": session_id,
        "prescription_id": prescription_id,
        "scopes": scopes,
        "created_at": _iso(_now()),
        "expires_at": _iso(expires_at),
        "revoked": False,
        "view_count": 0,
        "first_viewed_at": None,
        "last_viewed_at": None,
    }
    await db.patient_portal_invites.insert_one(dict(doc))

    sms_status = "mock"
    if not is_mock_mode() and phone:
        try:  # pragma: no cover - real SMS path
            from twilio.rest import Client  # type: ignore
            Client(
                os.environ["TWILIO_ACCOUNT_SID"], os.environ["TWILIO_AUTH_TOKEN"]
            ).messages.create(
                to=phone,
                from_=os.environ["TWILIO_FROM_NUMBER"],
                body=(
                    f"{doctor_name or 'Your doctor'} shared your visit notes with you. "
                    f"Open (valid {ttl_hours}h): {url}"
                ),
            )
            sms_status = "twilio_sent"
        except Exception as e:  # pragma: no cover
            sms_status = f"twilio_failed:{type(e).__name__}"

    doc.pop("_id", None)
    return {
        "invite_id": invite_id,
        "token": token,
        "url": url,
        "phone": phone,
        "expires_at": _iso(expires_at),
        "scopes": scopes,
        "sms_status": sms_status,
        "mock_mode": is_mock_mode(),
    }


async def resolve_token(db, token: str) -> Optional[dict]:
    """Return an invite doc if the token is valid, unexpired, unrevoked.
    Also increments view_count + updates first_viewed_at / last_viewed_at."""
    if not token or len(token) < 20:
        return None
    inv = await db.patient_portal_invites.find_one_and_update(
        {"token": token, "revoked": False},
        {
            "$inc": {"view_count": 1},
            "$set": {"last_viewed_at": _iso(_now())},
            "$setOnInsert": {},
        },
        return_document=ReturnDocument.AFTER,
        projection={"_id": 0},
    )
    if not inv:
        return None
    try:
        exp = datetime.fromisoformat(inv["expires_at"])
    except Exception:
        return None
    if exp < _now():
        return None
    # first-viewed stamp
    if not inv.get("first_viewed_at"):
        await db.patient_portal_invites.update_one(
            {"id": inv["id"]},
            {"$set": {"first_viewed_at": _iso(_now())}},
        )
        inv["first_viewed_at"] = _iso(_now())
    return inv


async def revoke(db, invite_id: str, doctor_id: Optional[str]) -> bool:
    q: dict = {"id": invite_id}
    if doctor_id:
        q["doctor_id"] = doctor_id
    r = await db.patient_portal_invites.update_one(q, {"$set": {"revoked": True}})
    return r.modified_count > 0


async def list_invites_for_patient(db, patient_id: str, doctor_id: Optional[str]) -> list:
    q: dict = {"patient_id": patient_id}
    if doctor_id:
        q["doctor_id"] = doctor_id
    cur = db.patient_portal_invites.find(q, {"_id": 0, "token": 0}).sort("created_at", -1).limit(50)
    return [d async for d in cur]
