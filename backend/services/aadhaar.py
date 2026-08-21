"""Government ID validation for OPD registration.

MVP validators:
  - Aadhaar: 12-digit + Verhoeff checksum (offline, no UIDAI call).
  - Passport (India): letter + 7 digits.
  - Voter ID (EPIC): 3 letters + 7 digits.

Real biometric/eKYC (Signzy, Karza, DigiLocker) can plug in behind the
same `verify_id_number()` façade later — MVP treats a valid checksum + a
verified phone OTP + selfie-liveness as sufficient anti-fake signal.
"""
from __future__ import annotations

import hashlib
import re
from typing import Tuple

# Verhoeff lookup tables (public domain).
_D = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
    [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
    [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
    [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
    [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
    [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
    [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
    [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
    [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
]
_P = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
    [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
    [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
    [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
    [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
    [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
    [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
]


def _verhoeff_check(number: str) -> bool:
    c = 0
    for i, ch in enumerate(reversed(number)):
        c = _D[c][_P[i % 8][int(ch)]]
    return c == 0


_AADHAAR_RE = re.compile(r"^\d{12}$")
_PASSPORT_RE = re.compile(r"^[A-PR-WYa-pr-wy][0-9]{7}$")  # exclude Q, X, Z per issuing rules
_VOTER_RE = re.compile(r"^[A-Za-z]{3}[0-9]{7}$")

ID_TYPES = ("aadhaar", "passport", "voter")


def normalize(id_type: str, raw: str) -> str:
    """Strip spaces/dashes, uppercase where relevant."""
    if raw is None:
        return ""
    s = re.sub(r"[\s\-]", "", str(raw))
    if id_type in ("passport", "voter"):
        s = s.upper()
    return s


def validate(id_type: str, raw: str) -> Tuple[bool, str]:
    """Return (is_valid, normalized). is_valid=False if format wrong."""
    if id_type not in ID_TYPES:
        return False, ""
    s = normalize(id_type, raw)
    if id_type == "aadhaar":
        if not _AADHAAR_RE.match(s):
            return False, s
        return _verhoeff_check(s), s
    if id_type == "passport":
        return bool(_PASSPORT_RE.match(s)), s
    if id_type == "voter":
        return bool(_VOTER_RE.match(s)), s
    return False, s


def mask(id_type: str, normalized: str) -> str:
    """Return a display-safe masked form (last 4 visible)."""
    if not normalized:
        return ""
    tail = normalized[-4:]
    return f"XXXX-XXXX-{tail}" if id_type == "aadhaar" else f"{'X' * (len(normalized) - 4)}{tail}"


def last4(normalized: str) -> str:
    return normalized[-4:] if normalized and len(normalized) >= 4 else normalized


def stable_hash(normalized: str, salt: str) -> str:
    """SHA-256 hex of (salt + normalized). Used for duplicate detection without
    storing the plaintext ID."""
    h = hashlib.sha256()
    h.update((salt or "").encode("utf-8"))
    h.update(normalized.encode("utf-8"))
    return h.hexdigest()
