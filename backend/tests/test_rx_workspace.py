"""Tests for the Context-Aware Prescription workspace endpoints.
Covers: medicine search, workspace context, status machine, confirm flow,
completeness check, and audit-trail preservation.

Auth-required is disabled here via AUTH_REQUIRED=false envvar for these tests.
"""
from __future__ import annotations

import os
import uuid

import pytest
from fastapi.testclient import TestClient


os.environ.setdefault("AUTH_REQUIRED", "false")


@pytest.fixture(scope="module")
def client():
    # Import here so env vars above take effect before server binds them
    from server import app
    with TestClient(app) as c:
        yield c


def _make_rx(client, patient_name="Rx Test Patient"):
    r = client.post("/api/prescriptions", json={
        "patient_name": patient_name,
        "diagnosis": "Viral fever",
        "meds": [{"name": "Paracetamol", "dose": "500mg"}],
    })
    assert r.status_code == 200, r.text
    return r.json()


def test_medicines_search_prefix(client):
    r = client.get("/api/medicines/search", params={"q": "para", "limit": 5})
    assert r.status_code == 200
    items = r.json()["items"]
    assert items, "expected results for 'para'"
    assert any("Paracetamol" in x["generic"] for x in items)


def test_medicines_search_sila_finds_silacare(client):
    """Product brief Section 6 example: 'Sila' must return Silacare quickly."""
    r = client.get("/api/medicines/search", params={"q": "sila"})
    items = r.json()["items"]
    assert any("Silacare" in x.get("display", "") for x in items[:3])


def test_medicines_search_empty_returns_empty(client):
    r = client.get("/api/medicines/search", params={"q": ""})
    assert r.status_code == 200
    assert r.json()["items"] == []


def test_rx_workspace_context_shape(client):
    rx = _make_rx(client, "Context Test")
    r = client.get(f"/api/prescriptions/{rx['id']}/workspace-context")
    assert r.status_code == 200
    body = r.json()
    for k in ("patient", "consultation", "relevant_history"):
        assert k in body, f"missing key {k}"
    assert body["patient"]["name"] == "Context Test"


def test_rx_completeness_flags_missing_fields(client):
    rx = _make_rx(client, "Complete Test")
    r = client.get(f"/api/prescriptions/{rx['id']}/completeness")
    assert r.status_code == 200
    body = r.json()
    # No dose/frequency/duration → should have warnings
    assert body["complete"] is False
    assert body["warnings"], "expected completeness warnings"


def test_status_starts_as_draft(client):
    rx = _make_rx(client, "Status Draft")
    assert rx["status"] == "DRAFT"


def test_confirm_transitions_status(client):
    rx = _make_rx(client, "Confirm Test")
    r = client.post(f"/api/prescriptions/{rx['id']}/confirm", json={
        "meds": [{"name": "Paracetamol 500mg", "dose": "1 tab", "frequency": "1-0-1",
                  "duration": "3 days", "route": "Oral", "food_instruction": "After food"}],
    })
    assert r.status_code == 200, r.text
    confirmed = r.json()
    assert confirmed["status"] == "CONFIRMED"
    assert confirmed["confirmed_at"] is not None


def test_confirm_rejects_empty_meds(client):
    # Create with empty meds now allowed for drafts…
    r0 = client.post("/api/prescriptions", json={"patient_name": "Empty Confirm", "meds": []})
    assert r0.status_code == 200, r0.text
    rx = r0.json()
    # …but confirming an empty Rx must fail.
    r = client.post(f"/api/prescriptions/{rx['id']}/confirm", json={"meds": []})
    assert r.status_code == 400


def test_patient_plan_requires_confirmation(client):
    rx = _make_rx(client, "Plan Test")
    # Not confirmed yet → should 400
    r = client.get(f"/api/prescriptions/{rx['id']}/patient-plan", params={"lang": "en"})
    assert r.status_code == 400, "patient plan must be gated on CONFIRMED"


def test_ai_suggest_requires_med_identity(client):
    rx = _make_rx(client, "Suggest Test")
    r = client.post(f"/api/prescriptions/{rx['id']}/ai-suggest-med", json={})
    assert r.status_code == 400


def test_med_item_extended_fields_persist(client):
    """Extended MedItem fields (strength, route, purpose, etc.) must persist."""
    r = client.post("/api/prescriptions", json={
        "patient_name": "Extended Fields",
        "diagnosis": "Test",
        "meds": [{
            "name": "Paracetamol",
            "generic": "Paracetamol",
            "brand": "Crocin",
            "strength": "500mg",
            "form": "Tablet",
            "med_id": "paracetamol_500",
            "dose": "1 tab",
            "frequency": "1-0-1",
            "duration": "3 days",
            "route": "Oral",
            "food_instruction": "After food",
            "purpose": "Fever",
            "patient_instruction": "Take with water",
        }],
    })
    assert r.status_code == 200, r.text
    rx = r.json()
    m = rx["meds"][0]
    for k in ("generic", "brand", "strength", "form", "med_id", "route",
              "food_instruction", "purpose", "patient_instruction"):
        assert m.get(k), f"field {k} did not persist"
