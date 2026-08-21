"""Backend tests for the OPD (kiosk) registration + queue flow."""
from __future__ import annotations

import os

import pytest
from fastapi.testclient import TestClient

# Ensure legacy auth-required setting doesn't block the kiosk endpoints (they
# are always public). The queue endpoints are auth-gated so we skip those cases.
os.environ["AUTH_REQUIRED"] = os.environ.get("AUTH_REQUIRED", "false")


@pytest.fixture(scope="module")
def client():
    from server import app
    with TestClient(app) as c:
        yield c


@pytest.fixture(autouse=True)
def _reset_rate_limits():
    """Kiosk endpoints share an in-memory sliding-window per IP. Since the
    test client uses a constant IP, we clear the buckets between tests so
    the 6-per-minute cap doesn't leak state across test cases."""
    from server import OTP_SEND_LIMITER, OPD_REGISTER_LIMITER
    OTP_SEND_LIMITER._buckets.clear()
    OPD_REGISTER_LIMITER._buckets.clear()
    yield


# --- Aadhaar Verhoeff sanity ---------------------------------------------------
def test_aadhaar_verhoeff_valid_and_invalid():
    from services.aadhaar import validate
    assert validate("aadhaar", "234123412346")[0] is True
    assert validate("aadhaar", "123456789012")[0] is False
    # non-digits fail
    assert validate("aadhaar", "abcdefghijkl")[0] is False
    assert validate("passport", "A1234567")[0] is True
    assert validate("passport", "12345678")[0] is False
    assert validate("voter", "ABC1234567")[0] is True


def test_aadhaar_mask_and_last4():
    from services.aadhaar import mask, last4
    assert last4("234123412346") == "2346"
    assert mask("aadhaar", "234123412346") == "XXXX-XXXX-2346"


# --- Full kiosk flow ----------------------------------------------------------
def _do_otp(client, phone):
    r = client.post("/api/opd/otp/send", json={"phone": phone})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] and body.get("dev_otp"), "mock mode should surface dev_otp"
    return body["phone"], body["dev_otp"]


def test_opd_send_verify_and_register_valid_aadhaar(client):
    canon, otp = _do_otp(client, "+919000011111")
    v = client.post("/api/opd/otp/verify", json={"phone": canon, "code": otp}).json()
    assert v["ok"], v
    reg = client.post("/api/opd/register", json={
        "verify_token": v["verify_token"], "phone": canon,
        "id_type": "aadhaar", "id_number": "234123412346",
        "name": "Test User", "dob": "1990-01-01", "gender": "male",
        "address": "123 Test Rd, Mumbai", "complaint": "cough since 3 days",
        "department": "general", "liveness_passed": True,
    })
    assert reg.status_code == 200, reg.text
    body = reg.json()
    assert body["token_number"] >= 1
    assert body["id_valid"] is True
    assert body["id_last4"] == "2346"
    assert body["patient_id"], "must link to patient"
    # Sensitive fields must NOT be returned in plaintext
    assert "id_number" not in body


def test_opd_rejects_invalid_aadhaar_checksum(client):
    canon, otp = _do_otp(client, "+919000022222")
    v = client.post("/api/opd/otp/verify", json={"phone": canon, "code": otp}).json()
    r = client.post("/api/opd/register", json={
        "verify_token": v["verify_token"], "phone": canon,
        "id_type": "aadhaar", "id_number": "123456789012",
        "name": "Bad Aadhaar", "complaint": "check",
        "liveness_passed": True,
    })
    assert r.status_code == 400
    assert "checksum" in r.json()["detail"].lower()


def test_opd_rejects_without_liveness(client):
    canon, otp = _do_otp(client, "+919000033333")
    v = client.post("/api/opd/otp/verify", json={"phone": canon, "code": otp}).json()
    r = client.post("/api/opd/register", json={
        "verify_token": v["verify_token"], "phone": canon,
        "id_type": "aadhaar", "id_number": "234123412346",
        "name": "No Selfie", "complaint": "check",
        "liveness_passed": False,
    })
    assert r.status_code == 400
    assert "liveness" in r.json()["detail"].lower()


def test_opd_verify_token_is_single_use(client):
    canon, otp = _do_otp(client, "+919000044444")
    v = client.post("/api/opd/otp/verify", json={"phone": canon, "code": otp}).json()
    payload = {
        "verify_token": v["verify_token"], "phone": canon,
        "id_type": "aadhaar", "id_number": "234123412346",
        "name": "Token Test", "complaint": "test",
        "liveness_passed": True,
    }
    r1 = client.post("/api/opd/register", json=payload)
    assert r1.status_code == 200
    r2 = client.post("/api/opd/register", json=payload)
    assert r2.status_code == 400
    assert "verify_token" in r2.json()["detail"]


def test_opd_wrong_otp_code(client):
    canon, _otp = _do_otp(client, "+919000055555")
    r = client.post("/api/opd/otp/verify", json={"phone": canon, "code": "000000"})
    # 6/6 attempts still gives at least a rejection with useful msg
    assert r.status_code == 400
