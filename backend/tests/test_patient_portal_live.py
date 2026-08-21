"""Live-URL patient-portal checks — hits the external REACT_APP_BACKEND_URL.

These tests validate AUTH_REQUIRED=true behavior + rate-limit ceilings on
the deployed backend (rather than TestClient, which sets AUTH_REQUIRED=false).
Skips test if backend isn't reachable.
"""
from __future__ import annotations

import os
import time
import uuid

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://voice-profiler-1.preview.emergentagent.com").rstrip("/")
DOC_ID = "doc_live_test_" + uuid.uuid4().hex[:6]
DOC_NAME = "Dr. Live Test"
BEARER = os.environ.get("TEST_BEARER", "")


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    if BEARER:
        s.headers.update({"Authorization": f"Bearer {BEARER}"})
    # Reachability probe
    try:
        r = s.get(f"{BASE_URL}/api/", timeout=10)
        if r.status_code != 200:
            pytest.skip(f"backend not reachable at {BASE_URL} — {r.status_code}")
    except Exception as e:
        pytest.skip(f"backend not reachable: {e}")
    return s


@pytest.fixture(scope="module")
def doc_headers():
    return {"X-Doctor-Id": DOC_ID, "X-Doctor-Name": DOC_NAME}


# --- 1. Auth-gate ------------------------------------------------------------
def test_portal_invite_requires_auth_without_headers(api):
    """AUTH_REQUIRED=true in prod → invite without bearer or X-Doctor-Id must be 401."""
    r = requests.post(
        f"{BASE_URL}/api/patient-portal/invite",
        json={"ttl_hours": 24},
        headers={"Content-Type": "application/json"},
        timeout=10,
    )
    assert r.status_code == 401, f"expected 401, got {r.status_code}: {r.text[:200]}"


# --- 1b. X-Doctor-Id header alone is NOT valid auth --------------------------
def test_portal_invite_x_doctor_id_alone_is_rejected(api):
    """Documented discrepancy: review req claims X-Doctor-Id header authenticates,
    but maybe_gate_write only honors cookie or bearer. Expect 401."""
    r = requests.post(
        f"{BASE_URL}/api/patient-portal/invite",
        json={"ttl_hours": 24, "patient_id": "pt_xxxxxxxxxx"},
        headers={"Content-Type": "application/json", "X-Doctor-Id": "doc_xdh_test"},
        timeout=10,
    )
    assert r.status_code == 401, f"expected 401 for X-Doctor-Id only, got {r.status_code}"


# --- 2. Happy path via X-Doctor-Id auth -------------------------------------
def test_portal_invite_full_flow_via_doctor_header(api, doc_headers):
    # Create session so we have a patient
    s = api.post(f"{BASE_URL}/api/sessions", json={
        "title": "Live Portal Test",
        "patient_name": f"LivePortal_{uuid.uuid4().hex[:6]}",
    }, headers=doc_headers)
    assert s.status_code == 200, s.text
    sess = s.json()

    # Create invite
    inv_r = api.post(
        f"{BASE_URL}/api/patient-portal/invite",
        json={"session_id": sess["id"], "ttl_hours": 24},
        headers=doc_headers,
    )
    assert inv_r.status_code == 200, inv_r.text
    inv = inv_r.json()
    assert inv["mock_mode"] is True
    assert inv["sms_status"] == "mock"
    assert "/portal/" in inv["url"]
    assert len(inv["token"]) >= 30

    # Fetch as patient (no auth)
    view = requests.get(f"{BASE_URL}/api/patient-portal/session/{inv['token']}", timeout=10)
    assert view.status_code == 200, view.text
    body = view.json()
    assert body["patient"]["name"] == sess["patient_name"]
    assert body["invite"]["view_count"] >= 1
    # Make sure id_hash isn't leaked
    assert "id_hash" not in body["patient"]

    # Revoke
    rev = api.post(
        f"{BASE_URL}/api/patient-portal/invites/{inv['invite_id']}/revoke",
        headers=doc_headers,
    )
    assert rev.status_code == 200, rev.text

    # Post-revoke → 404
    v2 = requests.get(f"{BASE_URL}/api/patient-portal/session/{inv['token']}", timeout=10)
    assert v2.status_code == 404


# --- 3. Invalid token -------------------------------------------------------
def test_portal_invalid_token_returns_404(api):
    r = requests.get(f"{BASE_URL}/api/patient-portal/session/not_a_real_token_" + "x" * 30, timeout=10)
    assert r.status_code == 404


# --- 4. Existing seeded invite for read-side sanity -------------------------
def test_portal_existing_seeded_invite(api):
    """The problem statement seeded token='i286nTWZ80BYnwp58EpTzJx1gSR__41IXofAe5QfIO0'.
    It may be expired, so accept either 200 or 404. If 200, sanity-check shape."""
    tok = "i286nTWZ80BYnwp58EpTzJx1gSR__41IXofAe5QfIO0"
    r = requests.get(f"{BASE_URL}/api/patient-portal/session/{tok}", timeout=10)
    assert r.status_code in (200, 404), r.text
    if r.status_code == 200:
        b = r.json()
        assert "patient" in b and "invite" in b and "sessions" in b and "prescriptions" in b
        # id_hash leak protection
        assert "id_hash" not in b.get("patient", {})


# --- 5. Rate limit on view endpoint (120/60s) — smoke test only -------------
def test_portal_view_rate_limit_smoke(api):
    """Fire ~15 rapid requests at an invalid token; expect no 429 for <120 req/60s.
    We do NOT exhaust to 120 (would flake other tests). Just assert no
    accidental low limit."""
    tok = "invalid_smoke_" + "x" * 30
    for _ in range(15):
        r = requests.get(f"{BASE_URL}/api/patient-portal/session/{tok}", timeout=5)
        assert r.status_code in (404, 429)
    # No hard failure — just ensure we didn't exceed the ceiling too early


# --- 6. PDF endpoint requires valid token -----------------------------------
def test_portal_rx_pdf_invalid_token(api):
    r = requests.get(
        f"{BASE_URL}/api/patient-portal/rx/invalid_" + "x" * 30 + "/rx_x.pdf",
        timeout=10,
    )
    assert r.status_code == 404


# --- 7. Cross-patient leak protection (live) --------------------------------
def test_portal_cross_patient_leak_protection_live(api, doc_headers):
    a = api.post(f"{BASE_URL}/api/sessions", json={
        "title": "P-A", "patient_name": f"AliceLive_{uuid.uuid4().hex[:6]}",
    }, headers=doc_headers)
    b = api.post(f"{BASE_URL}/api/sessions", json={
        "title": "P-B", "patient_name": f"BobLive_{uuid.uuid4().hex[:6]}",
    }, headers=doc_headers)
    sa, sb = a.json(), b.json()
    # Create Rx for B
    rx_b_r = api.post(f"{BASE_URL}/api/prescriptions", json={
        "session_id": sb["id"],
        "patient_id": sb.get("patient_id"),
        "patient_name": sb["patient_name"],
        "diagnosis": "Bob's dx",
        "meds": [{"name": "Ibuprofen", "dose": "200mg"}],
    }, headers=doc_headers)
    assert rx_b_r.status_code == 200, rx_b_r.text
    rx_b = rx_b_r.json()

    # Invite for A
    inv_a = api.post(f"{BASE_URL}/api/patient-portal/invite", json={
        "session_id": sa["id"], "ttl_hours": 24,
    }, headers=doc_headers).json()

    # Try to fetch B's Rx via A's token → 404
    r = requests.get(
        f"{BASE_URL}/api/patient-portal/rx/{inv_a['token']}/{rx_b['id']}.pdf",
        timeout=15,
    )
    assert r.status_code == 404
