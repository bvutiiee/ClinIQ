"""Backend tests for the Patient-Side Portal magic-link flow."""
from __future__ import annotations

import os
import pytest
from fastapi.testclient import TestClient

os.environ["AUTH_REQUIRED"] = "false"


@pytest.fixture(scope="module")
def client():
    from server import app
    with TestClient(app) as c:
        yield c


@pytest.fixture(autouse=True)
def _reset_rate_limits():
    from server import (
        OTP_SEND_LIMITER, OPD_REGISTER_LIMITER,
        PORTAL_INVITE_LIMITER, PORTAL_VIEW_LIMITER,
    )
    for l in (OTP_SEND_LIMITER, OPD_REGISTER_LIMITER, PORTAL_INVITE_LIMITER, PORTAL_VIEW_LIMITER):
        l._buckets.clear()
    yield


def _make_session(client, patient_name: str = "Portal Patient") -> dict:
    """Create a session with a patient via the /sessions endpoint."""
    r = client.post("/api/sessions", json={
        "title": "Portal Test Visit", "patient_name": patient_name,
        "doctor_id": "doc_test_1", "doctor_name": "Dr. Portal",
    })
    assert r.status_code == 200, r.text
    return r.json()


def _create_prescription(client, session_id: str, patient_id: str, patient_name: str = "Portal Patient") -> dict:
    r = client.post("/api/prescriptions", json={
        "session_id": session_id,
        "patient_id": patient_id,
        "patient_name": patient_name,
        "doctor_id": "doc_test_1",
        "diagnosis": "Test dx",
        "meds": [{"name": "Amoxicillin", "dosage": "500mg", "frequency": "TID", "duration": "5 days"}],
    })
    assert r.status_code == 200, r.text
    return r.json()


# --- Happy path ----------------------------------------------------------------
def test_portal_full_flow_from_session(client):
    s = _make_session(client)
    r = client.post("/api/patient-portal/invite", json={
        "session_id": s["id"], "phone": "+919000000001", "ttl_hours": 24,
    })
    assert r.status_code == 200, r.text
    inv = r.json()
    assert inv["token"] and len(inv["token"]) >= 30
    assert inv["mock_mode"] is True
    assert inv["sms_status"] == "mock"
    assert "/portal/" in inv["url"]

    # Fetch the payload via token
    view = client.get(f"/api/patient-portal/session/{inv['token']}").json()
    assert view["patient"]["name"] == "Portal Patient"
    assert len(view["sessions"]) >= 1
    assert view["sessions"][0]["id"] == s["id"]
    assert view["invite"]["view_count"] == 1  # first view

    # View again — counter increments
    v2 = client.get(f"/api/patient-portal/session/{inv['token']}").json()
    assert v2["invite"]["view_count"] >= 2


def test_portal_expired_link_rejected(client):
    s = _make_session(client)
    r = client.post("/api/patient-portal/invite", json={
        "session_id": s["id"], "ttl_hours": 1,
    })
    inv = r.json()

    # Manually push expiry into the past
    from motor.motor_asyncio import AsyncIOMotorClient
    import asyncio, os as _os
    async def push_expired():
        c = AsyncIOMotorClient(_os.environ["MONGO_URL"])
        d = c[_os.environ["DB_NAME"]]
        await d.patient_portal_invites.update_one(
            {"id": inv["invite_id"]},
            {"$set": {"expires_at": "2020-01-01T00:00:00+00:00"}},
        )
        c.close()
    asyncio.get_event_loop().run_until_complete(push_expired())

    r2 = client.get(f"/api/patient-portal/session/{inv['token']}")
    assert r2.status_code == 404
    assert "expired" in r2.json()["detail"].lower() or "invalid" in r2.json()["detail"].lower()


def test_portal_invalid_token_rejected(client):
    r = client.get("/api/patient-portal/session/notarealtoken_" + "x" * 30)
    assert r.status_code == 404


def test_portal_revoke_works(client):
    s = _make_session(client)
    inv = client.post("/api/patient-portal/invite", json={
        "session_id": s["id"], "ttl_hours": 24,
    }).json()
    # First read OK
    assert client.get(f"/api/patient-portal/session/{inv['token']}").status_code == 200
    # Revoke
    r = client.post(f"/api/patient-portal/invites/{inv['invite_id']}/revoke")
    assert r.status_code == 200
    # After revoke — 404
    assert client.get(f"/api/patient-portal/session/{inv['token']}").status_code == 404


def test_portal_prescription_scope(client):
    s = _make_session(client)
    rx = _create_prescription(client, s["id"], s.get("patient_id"))
    inv = client.post("/api/patient-portal/invite", json={
        "prescription_id": rx["id"], "ttl_hours": 24,
    }).json()
    view = client.get(f"/api/patient-portal/session/{inv['token']}").json()
    assert len(view["prescriptions"]) == 1
    assert view["prescriptions"][0]["id"] == rx["id"]

    # PDF download works
    pdf = client.get(f"/api/patient-portal/rx/{inv['token']}/{rx['id']}.pdf")
    assert pdf.status_code == 200
    assert pdf.headers["content-type"] == "application/pdf"
    assert pdf.content.startswith(b"%PDF")


def test_portal_cannot_read_other_patient_rx(client):
    """Invite bound to patient A must NOT expose patient B's Rx."""
    import uuid as _uu
    n_a, n_b = f"Alice_{_uu.uuid4().hex[:6]}", f"Bob_{_uu.uuid4().hex[:6]}"
    a = _make_session(client, patient_name=n_a)
    b = _make_session(client, patient_name=n_b)
    assert a.get("patient_id") != b.get("patient_id"), "sessions must belong to different patients"
    rx_a = _create_prescription(client, a["id"], a.get("patient_id"), patient_name=n_a)
    rx_b = _create_prescription(client, b["id"], b.get("patient_id"), patient_name=n_b)

    inv_a = client.post("/api/patient-portal/invite", json={
        "session_id": a["id"], "ttl_hours": 24,
    }).json()

    # Directly try to fetch B's Rx PDF through A's token
    r = client.get(f"/api/patient-portal/rx/{inv_a['token']}/{rx_b['id']}.pdf")
    assert r.status_code == 404
    # And through the JSON view — B's Rx must not appear
    view = client.get(f"/api/patient-portal/session/{inv_a['token']}").json()
    ids = {rx["id"] for rx in view["prescriptions"]}
    assert rx_b["id"] not in ids


def test_portal_invite_requires_patient_id(client):
    r = client.post("/api/patient-portal/invite", json={"ttl_hours": 24})
    assert r.status_code == 400
