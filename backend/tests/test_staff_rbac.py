"""Backend tests for the 4-role RBAC + Staff + Departments module."""
from __future__ import annotations

import asyncio
import os
import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("AUTH_REQUIRED", "false")
os.environ.setdefault("ADMIN_EMAILS", "admin@cliniq.test,alexis@cliniq.test")


@pytest.fixture(scope="module")
def client():
    from server import app
    with TestClient(app) as c:
        yield c


@pytest.fixture(autouse=True)
def _cleanup_staff():
    async def _clear():
        db = _fresh_db()
        await db.staff.delete_many({})
    _run(_clear())
    yield
    _run(_clear())


def _run(coro):
    return asyncio.get_event_loop().run_until_complete(coro)


def _fresh_db():
    """Fresh Motor client bound to the current test event loop."""
    from motor.motor_asyncio import AsyncIOMotorClient
    c = AsyncIOMotorClient(os.environ["MONGO_URL"])
    return c[os.environ["DB_NAME"]]


def _seed_user_sync(email: str, role: str) -> str:
    """Insert a users doc + user_session so a bearer token works in tests."""
    from datetime import datetime, timezone, timedelta
    uid = f"user_test_{role}_{email.split('@')[0]}"
    tok = f"tok_test_{role}_{email.split('@')[0]}"

    async def _do():
        db = _fresh_db()
        await db.users.delete_many({"user_id": uid})
        await db.user_sessions.delete_many({"session_token": tok})
        await db.users.insert_one({
            "user_id": uid, "email": email, "name": email.split("@")[0],
            "role": role, "picture": None, "staff_id": None,
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
        await db.user_sessions.insert_one({
            "session_token": tok, "user_id": uid,
            "created_at": datetime.now(timezone.utc),
            "expires_at": datetime.now(timezone.utc) + timedelta(days=1),
        })

    _run(_do())
    return tok


# --- Departments -------------------------------------------------------------
def test_departments_are_seeded(client):
    r = client.get("/api/departments")
    assert r.status_code == 200, r.text
    codes = {d["code"] for d in r.json()}
    assert {"general", "cardiology", "pediatrics"}.issubset(codes)


def test_department_create_requires_admin(client):
    r = client.post("/api/departments", json={"name": "Oncology"})
    assert r.status_code == 401


def test_admin_can_create_department(client):
    import uuid as _u
    tok = _seed_user_sync("admin@cliniq.test", "admin")
    name = f"Radiology-{_u.uuid4().hex[:6]}"
    r = client.post("/api/departments",
                    headers={"Authorization": f"Bearer {tok}"},
                    json={"name": name})
    assert r.status_code == 200, r.text
    assert r.json()["name"] == name


# --- Staff CRUD --------------------------------------------------------------
def test_admin_can_create_and_list_staff(client):
    tok_admin  = _seed_user_sync("admin@cliniq.test", "admin")
    tok_doctor = _seed_user_sync("doc@cliniq.test",   "doctor")
    h_admin = {"Authorization": f"Bearer {tok_admin}"}
    h_doc   = {"Authorization": f"Bearer {tok_doctor}"}

    r = client.post("/api/staff", headers=h_admin, json={
        "name": "Dr. David Wilson", "email": "d.wilson@cliniq.test",
        "role": "doctor", "specialty": "Cardiology",
        "phone": "+15551234", "experience_years": 15,
    })
    assert r.status_code == 200, r.text
    doc = r.json()
    assert doc["id"].startswith("stf_")
    assert doc["schedule"]["mon"]["on"] is True
    assert doc["schedule"]["sun"]["on"] is False

    r = client.get("/api/staff", headers=h_doc)
    assert r.status_code == 200
    items = r.json()["items"]
    assert any(s["email"] == "d.wilson@cliniq.test" for s in items)

    r = client.post("/api/staff", headers=h_doc, json={
        "name": "Nurse A", "email": "a@x.test", "role": "nurse",
    })
    assert r.status_code == 403


def test_non_admin_gets_sensitive_fields_stripped(client):
    tok_admin = _seed_user_sync("admin@cliniq.test", "admin")
    tok_nurse = _seed_user_sync("nurse@cliniq.test", "nurse")
    r = client.post("/api/staff",
                    headers={"Authorization": f"Bearer {tok_admin}"}, json={
        "name": "Dr. X", "email": "dx@cliniq.test", "role": "doctor",
        "address": "12 Secret Rd", "dob": "1980-01-01", "notes": "internal",
    })
    assert r.status_code == 200, r.text

    r = client.get("/api/staff", headers={"Authorization": f"Bearer {tok_nurse}"})
    row = next(i for i in r.json()["items"] if i["email"] == "dx@cliniq.test")
    assert "address" not in row and "dob" not in row and "notes" not in row

    r = client.get("/api/staff", headers={"Authorization": f"Bearer {tok_admin}"})
    row = next(i for i in r.json()["items"] if i["email"] == "dx@cliniq.test")
    assert row["address"] == "12 Secret Rd"


def test_admin_bootstrap_via_env_whitelist(client):
    from services.auth import upsert_user_and_session

    async def _seed():
        db = _fresh_db()
        await db.users.delete_many({"email": {"$in": ["alexis@cliniq.test", "someone@random.test"]}})
        u1, _, _ = await upsert_user_and_session(db, {
            "email": "alexis@cliniq.test", "name": "Alexis Taylor",
            "session_token": "tok_alexis_test_1",
        })
        u2, _, _ = await upsert_user_and_session(db, {
            "email": "someone@random.test", "name": "Random",
            "session_token": "tok_random_test_1",
        })
        return u1, u2
    u1, u2 = _run(_seed())
    assert u1.role == "admin"
    assert u2.role == "doctor"


def test_staff_pre_seeded_before_login_gets_linked(client):
    from services.auth import upsert_user_and_session

    tok_admin = _seed_user_sync("admin@cliniq.test", "admin")
    r = client.post("/api/staff",
                    headers={"Authorization": f"Bearer {tok_admin}"}, json={
        "name": "Nurse Priya", "email": "priya@cliniq.test",
        "role": "nurse", "specialty": "Emergency",
    })
    assert r.status_code == 200, r.text
    staff = r.json()
    assert staff["user_id"] is None

    async def _login():
        db = _fresh_db()
        await db.users.delete_many({"email": "priya@cliniq.test"})
        return await upsert_user_and_session(db, {
            "email": "priya@cliniq.test", "name": "Priya",
            "session_token": "tok_priya_test_1",
        })
    user, _, _ = _run(_login())
    assert user.role == "nurse"
    assert user.staff_id == staff["id"]

    async def _fetch():
        return await _fresh_db().staff.find_one({"id": staff["id"]}, {"_id": 0})
    linked = _run(_fetch())
    assert linked["user_id"] == user.user_id


def test_schedule_pill_row_default_shape():
    from services.staff import default_schedule
    sch = default_schedule()
    assert set(sch.keys()) == {"mon", "tue", "wed", "thu", "fri", "sat", "sun"}
    assert sch["mon"]["on"] is True
    assert sch["sat"]["on"] is False
    assert sch["mon"]["start"] == "09:00"


def test_email_uniqueness(client):
    tok = _seed_user_sync("admin@cliniq.test", "admin")
    h = {"Authorization": f"Bearer {tok}"}
    r1 = client.post("/api/staff", headers=h, json={
        "name": "Dup 1", "email": "dup@cliniq.test", "role": "doctor",
    })
    assert r1.status_code == 200
    r2 = client.post("/api/staff", headers=h, json={
        "name": "Dup 2", "email": "dup@cliniq.test", "role": "nurse",
    })
    assert r2.status_code == 400
    assert "already exists" in r2.json()["detail"]


def test_role_update_syncs_user_role(client):
    tok_admin = _seed_user_sync("admin@cliniq.test", "admin")
    r = client.post("/api/staff",
                    headers={"Authorization": f"Bearer {tok_admin}"}, json={
        "name": "Role Sync", "email": "rs@cliniq.test", "role": "nurse",
    })
    staff = r.json()
    from services.auth import upsert_user_and_session
    async def _login():
        db = _fresh_db()
        await db.users.delete_many({"email": "rs@cliniq.test"})
        return await upsert_user_and_session(db, {
            "email": "rs@cliniq.test", "name": "RS", "session_token": "tok_rs_1",
        })
    user, _, _ = _run(_login())
    assert user.role == "nurse"
    r = client.patch(f"/api/staff/{staff['id']}",
                     headers={"Authorization": f"Bearer {tok_admin}"},
                     json={"role": "doctor"})
    assert r.status_code == 200
    async def _fetch():
        return await _fresh_db().users.find_one({"user_id": user.user_id}, {"_id": 0})
    updated_user = _run(_fetch())
    assert updated_user["role"] == "doctor"
