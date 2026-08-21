"""External-URL smoke/integration tests for the OPD kiosk endpoints.

Uses REACT_APP_BACKEND_URL (public ingress) so we exercise the same routing
end-users hit. Complements test_opd.py (which uses TestClient in-process).
"""
from __future__ import annotations

import os
import time
import uuid

import pytest
import requests


BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    # Fallback to reading frontend .env directly if this test is invoked
    # without the env exported to the shell.
    from pathlib import Path
    try:
        for line in Path("/app/frontend/.env").read_text().splitlines():
            if line.startswith("REACT_APP_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().rstrip("/")
                break
    except Exception:
        pass

pytestmark = pytest.mark.skipif(not BASE_URL, reason="REACT_APP_BACKEND_URL not set")


def _uniq_phone() -> str:
    # 10 digits — auto-normalized to +91 by backend
    return "9" + f"{uuid.uuid4().int % 10**9:09d}"


def _uniq_ip() -> dict:
    """Fresh X-Forwarded-For per test to avoid the per-IP sliding-window limiter
    leaking state across our test cases (backend keys off first XFF hop)."""
    return {"X-Forwarded-For": f"10.{uuid.uuid4().int % 256}.{uuid.uuid4().int % 256}.{uuid.uuid4().int % 256}"}


# --- Health / connectivity -----------------------------------------------------
def test_backend_health():
    r = requests.get(f"{BASE_URL}/api/health", timeout=10)
    assert r.status_code == 200
    data = r.json()
    assert data["status"] == "ok"


# --- OTP send/verify happy path -----------------------------------------------
def test_otp_send_returns_dev_otp():
    phone = _uniq_phone()
    r = requests.post(f"{BASE_URL}/api/opd/otp/send", json={"phone": phone}, headers=_uniq_ip(), timeout=10)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] is True
    assert body.get("dev_otp"), "mock mode should surface dev_otp"
    assert body["phone"].startswith("+91")
    assert body["mode"] == "mock"


def test_otp_verify_wrong_code_returns_attempts_left():
    phone = _uniq_phone()
    hdrs = _uniq_ip()
    send = requests.post(f"{BASE_URL}/api/opd/otp/send", json={"phone": phone}, headers=hdrs, timeout=10).json()
    canon = send["phone"]
    r = requests.post(
        f"{BASE_URL}/api/opd/otp/verify",
        json={"phone": canon, "code": "000000"},
        headers=hdrs,
        timeout=10,
    )
    assert r.status_code == 400, r.text
    detail = r.json()["detail"].lower()
    assert "attempts left" in detail or "attempt" in detail


def test_otp_send_and_verify_returns_verify_token():
    phone = _uniq_phone()
    hdrs = _uniq_ip()
    send = requests.post(f"{BASE_URL}/api/opd/otp/send", json={"phone": phone}, headers=hdrs, timeout=10).json()
    canon = send["phone"]
    otp = send["dev_otp"]
    r = requests.post(
        f"{BASE_URL}/api/opd/otp/verify",
        json={"phone": canon, "code": otp},
        headers=hdrs,
        timeout=10,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] is True
    assert body["verify_token"].startswith("vt_")
    assert body["phone"] == canon


# --- Register happy + failure paths -------------------------------------------
def _fresh_verify_token(phone: str) -> tuple[str, str]:
    hdrs = _uniq_ip()
    send = requests.post(f"{BASE_URL}/api/opd/otp/send", json={"phone": phone}, headers=hdrs, timeout=10).json()
    canon = send["phone"]
    otp = send["dev_otp"]
    v = requests.post(
        f"{BASE_URL}/api/opd/otp/verify",
        json={"phone": canon, "code": otp},
        headers=hdrs,
        timeout=10,
    ).json()
    return canon, v["verify_token"]


def test_register_valid_aadhaar_succeeds():
    phone = _uniq_phone()
    canon, vt = _fresh_verify_token(phone)
    r = requests.post(
        f"{BASE_URL}/api/opd/register",
        json={
            "verify_token": vt,
            "phone": canon,
            "id_type": "aadhaar",
            "id_number": "234123412346",  # valid Verhoeff
            "name": "TEST External User",
            "dob": "1990-01-01",
            "gender": "male",
            "address": "123 Test Rd",
            "complaint": "cough since 2 days",
            "department": "general",
            "liveness_passed": True,
        },
        timeout=15,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["token_number"] >= 1
    assert body["token_display"].startswith("GEN-")
    assert body["patient_id"]
    assert body["id_valid"] is True
    assert body["id_last4"] == "2346"
    assert "id_number" not in body  # raw ID never returned


def test_register_invalid_aadhaar_returns_checksum_error():
    phone = _uniq_phone()
    canon, vt = _fresh_verify_token(phone)
    r = requests.post(
        f"{BASE_URL}/api/opd/register",
        json={
            "verify_token": vt,
            "phone": canon,
            "id_type": "aadhaar",
            "id_number": "123456789012",  # invalid Verhoeff
            "name": "Bad Aadhaar",
            "complaint": "test",
            "liveness_passed": True,
        },
        timeout=10,
    )
    assert r.status_code == 400, r.text
    assert "checksum" in r.json()["detail"].lower()


def test_register_without_liveness_fails():
    phone = _uniq_phone()
    canon, vt = _fresh_verify_token(phone)
    r = requests.post(
        f"{BASE_URL}/api/opd/register",
        json={
            "verify_token": vt,
            "phone": canon,
            "id_type": "aadhaar",
            "id_number": "234123412346",
            "name": "No Liveness",
            "complaint": "test",
            "liveness_passed": False,
        },
        timeout=10,
    )
    assert r.status_code == 400, r.text
    assert "liveness" in r.json()["detail"].lower()


def test_register_verify_token_is_single_use():
    phone = _uniq_phone()
    canon, vt = _fresh_verify_token(phone)
    payload = {
        "verify_token": vt,
        "phone": canon,
        "id_type": "aadhaar",
        "id_number": "234123412346",
        "name": "TEST Single Use",
        "complaint": "check",
        "liveness_passed": True,
    }
    r1 = requests.post(f"{BASE_URL}/api/opd/register", json=payload, timeout=10)
    assert r1.status_code == 200, r1.text
    r2 = requests.post(f"{BASE_URL}/api/opd/register", json=payload, timeout=10)
    assert r2.status_code == 400
    detail = r2.json()["detail"].lower()
    assert "verify_token" in detail
    assert "invalid" in detail or "expired" in detail


# --- Rate limits ---------------------------------------------------------------
def test_otp_send_rate_limit_6_per_60s():
    """7th request within 60s from same IP should return 429."""
    # Pin one IP for this whole test — that's the point of the limiter
    hdrs = _uniq_ip()
    codes = []
    for i in range(7):
        r = requests.post(
            f"{BASE_URL}/api/opd/otp/send",
            json={"phone": _uniq_phone()},
            headers=hdrs,
            timeout=10,
        )
        codes.append(r.status_code)
        if r.status_code == 429:
            break
    # At least one 429 in the burst
    assert 429 in codes, f"expected 429 in {codes}"


# --- Public patient status lookup (id_hash MUST NOT leak) ---------------------
def test_public_registration_lookup_hides_id_hash():
    # Wait a bit to allow the rate-limit window from the previous test to move on
    time.sleep(2)
    phone = _uniq_phone()
    canon, vt = _fresh_verify_token(phone)
    reg = requests.post(
        f"{BASE_URL}/api/opd/register",
        json={
            "verify_token": vt,
            "phone": canon,
            "id_type": "aadhaar",
            "id_number": "234123412346",
            "name": "TEST Public Lookup",
            "complaint": "test",
            "liveness_passed": True,
        },
        timeout=10,
    ).json()
    reg_id = reg["id"]

    r = requests.get(f"{BASE_URL}/api/opd/queue/{reg_id}", timeout=10)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["id"] == reg_id
    assert "id_hash" not in body, "id_hash must not leak in public lookup"
    # But safe metadata is exposed
    assert body["token_number"] >= 1
    assert body["id_last4"] == "2346"


# --- Queue is auth-gated -------------------------------------------------------
def test_queue_list_requires_auth():
    r = requests.get(f"{BASE_URL}/api/opd/queue", timeout=10)
    # AUTH_REQUIRED=true → protected write/read endpoints via maybe_gate_write
    assert r.status_code == 401, f"expected 401, got {r.status_code}: {r.text}"
