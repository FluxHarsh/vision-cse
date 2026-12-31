import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import _failed_attempts, hash_password
from app.main import app
from app.models.auth import StaffUser, User
from app.models.registration import Registration
from app.services.event_lifecycle import today_ist


@pytest.fixture()
def client():
    _failed_attempts.clear()
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    TestingSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    Base.metadata.create_all(bind=engine)

    with TestingSession() as db:
        db.add_all([
            StaffUser(full_name="Admin One", email="admin1@visioncse.in", password_hash=hash_password("AdminOne@2026"), role="admin"),
            StaffUser(full_name="Mod One", email="mod1@visioncse.in", password_hash=hash_password("ModOne@2026"), role="moderator"),
        ])
        db.commit()

    def _override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_get_db
    with TestClient(app) as tc:
        yield tc, TestingSession
    app.dependency_overrides.clear()


def test_end_to_end_qr_attendance_and_duplicate_block(client):
    tc, Session = client

    # Admin creates free event so user account is confirmed immediately
    tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"})
    ev1 = tc.post("/api/v1/admin/events", json={"title": "Workshop A", "event_date": today_ist().isoformat(), "is_paid": False, "is_active": True, "status": "open"}).json()
    ev2 = tc.post("/api/v1/admin/events", json={"title": "Workshop B", "event_date": today_ist().isoformat(), "is_paid": False, "is_active": False, "status": "upcoming"}).json()
    tc.post("/api/v1/admin/auth/logout")

    # Public free registration
    r1 = tc.post(f"/api/v1/public/events/{ev1['id']}/register", data={"full_name": "Ananya", "email": "ananya@manit.edu", "phone": "9876543210"})
    assert r1.status_code == 201 and r1.json()["status"] == "confirmed"

    # Give Ananya a known password for user login test
    with Session() as db:
        u = db.scalar(select(User).where(User.email == "ananya@manit.edu"))
        u.password_hash = hash_password("Pass@12345")
        reg = db.scalar(select(Registration).where(Registration.email == "ananya@manit.edu"))
        reg_id, qr_token = reg.id, reg.qr_token
        db.commit()

    # User logs in -> sees unique QR pass; CANNOT call staff scan endpoint
    tc.post("/api/v1/user/auth/login", json={"email": "ananya@manit.edu", "password": "Pass@12345"})
    passes = tc.get("/api/v1/user/passes")
    assert passes.status_code == 200
    assert passes.json()[0]["qr_token"] == qr_token
    assert passes.json()[0]["is_present"] is False
    assert tc.post("/api/v1/staff/attendance/scan", json={"qr_token": qr_token}).status_code == 401
    tc.post("/api/v1/user/auth/logout")

    # Moderator scans QR -> succeeds (201)
    tc.post("/api/v1/moderator/auth/login", json={"email": "mod1@visioncse.in", "password": "ModOne@2026"})
    assert tc.post("/api/v1/staff/attendance/scan", json={"qr_token": qr_token, "event_id": ev2["id"]}).status_code == 400
    scan1 = tc.post("/api/v1/staff/attendance/scan", json={"qr_token": qr_token.lower(), "event_id": ev1["id"]})
    assert scan1.status_code == 201, scan1.text
    assert scan1.json()["entry"]["is_present"] is True
    assert scan1.json()["entry"]["method"] == "qr"

    # Duplicate scan -> BLOCKED with 409 Conflict!
    scan2 = tc.post("/api/v1/staff/attendance/scan", json={"qr_token": qr_token, "event_id": ev1["id"]})
    assert scan2.status_code == 409
    assert "Duplicate blocked" in scan2.json()["detail"]

    # Invalid QR -> 404
    assert tc.post("/api/v1/staff/attendance/scan", json={"qr_token": "QR-BOGUS-999"}).status_code == 404

    # Summary & CSV export work
    summary = tc.get(f"/api/v1/staff/attendance?event_id={ev1['id']}").json()
    assert summary["total_confirmed"] == 1 and summary["present_count"] == 1 and summary["attendance_rate_pct"] == 100
    assert tc.get(f"/api/v1/staff/attendance/export?event_id={ev1['id']}").status_code == 200

    # Unmark & mark manually
    assert tc.delete(f"/api/v1/staff/attendance/{reg_id}").status_code == 200
    assert tc.get(f"/api/v1/staff/attendance?event_id={ev1['id']}&filter=absent").json()["absent_count"] == 1
    manual = tc.post("/api/v1/staff/attendance/manual", json={"registration_id": reg_id})
    assert manual.status_code == 201 and manual.json()["entry"]["method"] == "manual"
    # Manual duplicate blocked too
    assert tc.post("/api/v1/staff/attendance/manual", json={"registration_id": reg_id}).status_code == 409
    tc.post("/api/v1/moderator/auth/logout")

    # User now sees Present on their dashboard pass!
    tc.post("/api/v1/user/auth/login", json={"email": "ananya@manit.edu", "password": "Pass@12345"})
    assert tc.get("/api/v1/user/passes").json()[0]["is_present"] is True
