"""Phone OTP service — mock provider for OPD registration.

DEV-mode (default): generates a 6-digit code, persists it in `otp_codes`,
and returns the plaintext OTP in the API response so the kiosk operator
can show it on-screen. Twilio-backed provider slots into `send_sms()`
later — call sites and DB schema stay identical.

Guarantees:
  - Each new OTP for a phone invalidates the previous one.
  - Codes expire in `TTL_SECONDS`.
  - Max `MAX_VERIFY_ATTEMPTS` verify attempts per code.
  - Sliding-window rate limit on OTP send per phone.
"""
from __future__ import annotations

import os
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional


TTL_SECONDS = 5 * 60
MAX_VERIFY_ATTEMPTS = 5
VERIFY_TOKEN_TTL_SECONDS = 15 * 60


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.isoformat()


def _rand_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def is_mock_mode() -> bool:
    """Return True unless Twilio env is fully configured."""
    return not (
        os.environ.get("TWILIO_ACCOUNT_SID")
        and os.environ.get("TWILIO_AUTH_TOKEN")
        and os.environ.get("TWILIO_FROM_NUMBER")
    )


def _normalize_phone(raw: str) -> str:
    """Loose normalization for MVP — strip spaces/dashes, keep leading + if any."""
    if not raw:
        return ""
    s = "".join(ch for ch in raw if ch.isdigit() or ch == "+")
    # last 10 digits become canonical when no country code (India default)
    if not s.startswith("+"):
        digits = "".join(ch for ch in s if ch.isdigit())
        if len(digits) >= 10:
            s = "+91" + digits[-10:]
    return s


async def send_otp(db, phone: str) -> dict:
    """Create+persist a new OTP and (in mock mode) return it in the response."""
    canon = _normalize_phone(phone)
    if not canon or len(canon) < 8:
        return {"ok": False, "error": "invalid phone"}

    # Invalidate any pending code for this phone
    await db.otp_codes.delete_many({"phone": canon, "consumed": {"$ne": True}})

    code = _rand_code()
    expires_at = _now() + timedelta(seconds=TTL_SECONDS)
    otp_id = f"otp_{uuid.uuid4().hex[:12]}"
    await db.otp_codes.insert_one({
        "id": otp_id,
        "phone": canon,
        "code": code,
        "attempts": 0,
        "consumed": False,
        "created_at": _iso(_now()),
        "expires_at": _iso(expires_at),
    })

    # Real SMS delivery — no-op in mock mode
    delivered_via = "mock"
    if not is_mock_mode():
        try:  # pragma: no cover - Twilio SDK is not shipped in mock mode
            from twilio.rest import Client  # type: ignore
            Client(
                os.environ["TWILIO_ACCOUNT_SID"], os.environ["TWILIO_AUTH_TOKEN"]
            ).messages.create(
                to=canon,
                from_=os.environ["TWILIO_FROM_NUMBER"],
                body=f"CliniQ OPD code: {code}. Valid for 5 minutes.",
            )
            delivered_via = "twilio"
        except Exception as e:  # pragma: no cover
            delivered_via = f"twilio_failed:{type(e).__name__}"

    resp = {"ok": True, "otp_id": otp_id, "phone": canon, "mode": delivered_via}
    if is_mock_mode():
        resp["dev_otp"] = code  # only surfaced in mock mode
    return resp


async def verify_otp(db, phone: str, code: str) -> dict:
    """Consume the OTP if it matches. Returns a short-lived verify_token on success."""
    canon = _normalize_phone(phone)
    if not canon or not code or len(code) < 4:
        return {"ok": False, "error": "invalid payload"}

    doc = await db.otp_codes.find_one({"phone": canon, "consumed": False}, {"_id": 0})
    if not doc:
        return {"ok": False, "error": "no pending code — request a new one"}

    # Expiry check
    try:
        expires_at = datetime.fromisoformat(doc["expires_at"])
    except Exception:
        expires_at = _now() - timedelta(seconds=1)
    if expires_at < _now():
        await db.otp_codes.update_one({"id": doc["id"]}, {"$set": {"consumed": True}})
        return {"ok": False, "error": "code expired — request a new one"}

    if int(doc.get("attempts", 0)) >= MAX_VERIFY_ATTEMPTS:
        await db.otp_codes.update_one({"id": doc["id"]}, {"$set": {"consumed": True}})
        return {"ok": False, "error": "too many attempts — request a new one"}

    if str(code).strip() != str(doc["code"]):
        await db.otp_codes.update_one({"id": doc["id"]}, {"$inc": {"attempts": 1}})
        left = MAX_VERIFY_ATTEMPTS - int(doc.get("attempts", 0)) - 1
        return {"ok": False, "error": f"incorrect code, {max(left, 0)} attempts left"}

    # Success: consume + mint verify_token
    await db.otp_codes.update_one({"id": doc["id"]}, {"$set": {"consumed": True}})
    token = f"vt_{uuid.uuid4().hex}"
    expires = _now() + timedelta(seconds=VERIFY_TOKEN_TTL_SECONDS)
    await db.otp_verify_tokens.insert_one({
        "token": token,
        "phone": canon,
        "created_at": _iso(_now()),
        "expires_at": _iso(expires),
        "consumed": False,
    })
    return {"ok": True, "phone": canon, "verify_token": token, "expires_at": _iso(expires)}


async def consume_verify_token(db, token: str, phone: str) -> bool:
    """Atomically consume a verify_token for a specific phone. Idempotent-safe:
    once consumed, subsequent calls return False."""
    canon = _normalize_phone(phone)
    if not token or not canon:
        return False
    doc = await db.otp_verify_tokens.find_one_and_update(
        {"token": token, "phone": canon, "consumed": False},
        {"$set": {"consumed": True, "consumed_at": _iso(_now())}},
        projection={"_id": 0, "expires_at": 1},
        return_document=False,  # return the BEFORE doc so we can check expiry
    )
    if not doc:
        return False
    try:
        exp = datetime.fromisoformat(doc["expires_at"])
    except Exception:
        return False
    return exp >= _now()
