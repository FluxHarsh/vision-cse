from datetime import date, timedelta
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
import pytest

from app.core.database import Base, get_db
from app.core.security import hash_password
from app.main import app
from app.models.auth import StaffUser, User
from app.models.registration import Registration
from app.services.event_lifecycle import parse_event_date_range, today_ist


@pytest.fixture()
def client():
    eng = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    TestingSession = sessionmaker(bind=eng, autoflush=False, autocommit=False, expire_on_commit=False)
    Base.metadata.create_all(bind=eng)

    with TestingSession() as db:
        db.add(StaffUser(full_name="Admin", email="admin@test.in", password_hash=hash_password("AdminPass@1"), role="admin", is_active=True))
        db.commit()

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as tc:
        yield tc, TestingSession
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=eng)
    eng.dispose()


def test_parse_event_date_ranges():
    assert parse_event_date_range("2027-01-30") == (date(2027, 1, 30), date(2027, 1, 30))
    assert parse_event_date_range("30–31 Jan 2027") == (date(2027, 1, 30), date(2027, 1, 31))
    assert parse_event_date_range("30 Jan – 1 Feb 2027") == (date(2027, 1, 30), date(2027, 2, 1))
    assert parse_event_date_range("30 Dec 2026 – 2 Jan 2027") == (date(2026, 12, 30), date(2027, 1, 2))
    assert parse_event_date_range("11–12 October, 2025") == (date(2025, 10, 11), date(2025, 10, 12))


def test_date_gates_for_registration_attendance_feedback_and_autocomplete(client):
    tc, Session = client
    today = today_ist()
    future_open = (today + timedelta(days=5)).isoformat()
    future_event = (today + timedelta(days=10)).isoformat()
    past_event = (today - timedelta(days=3)).isoformat()

    assert tc.post("/api/v1/admin/auth/login", json={"email": "admin@test.in", "password": "AdminPass@1"}).status_code == 200

    # 1. Event whose registration hasn't opened yet
    ev_future_reg = tc.post("/api/v1/admin/events", json={
        "title": "Future Reg Event",
        "event_date": future_event,
        "reg_open_at": future_open,
        "is_paid": False,
        "is_published": True,
        "status": "open",
    }).json()
    assert ev_future_reg["is_reg_open"] is False
    assert "Registrations open on" in ev_future_reg["reg_status_message"]
    r_blocked = tc.post(f"/api/v1/public/events/{ev_future_reg['id']}/register", data={
        "full_name": "Riya", "email": "riya@test.in", "phone": "9999999999",
    })
    assert r_blocked.status_code == 400
    assert "Registrations open on" in r_blocked.json()["detail"]

    # 2. Future event (reg open now, but event hasn't started) -> attendance & feedback blocked!
    ev_upcoming = tc.post("/api/v1/admin/events", json={
        "title": "Next Week Workshop",
        "event_date": future_event,
        "is_paid": False,
        "is_published": True,
        "status": "open",
    }).json()
    r_ok = tc.post(f"/api/v1/public/events/{ev_upcoming['id']}/register", data={
        "full_name": "Arjun", "email": "arjun@test.in", "phone": "9999999998",
    })
    assert r_ok.status_code == 201
    with Session() as db:
        arjun_reg = db.scalar(select(Registration).where(Registration.email == "arjun@test.in"))
        assert arjun_reg is not None
        reg_id = arjun_reg.id
        qr = arjun_reg.qr_token
        arjun_user = db.scalar(select(User).where(User.email == "arjun@test.in"))
        assert arjun_user is not None
        arjun_user.password_hash = hash_password("ArjunPass@1")
        db.commit()

    att_block = tc.post("/api/v1/staff/attendance/scan", json={"qr_token": qr, "event_id": ev_upcoming["id"]})
    assert att_block.status_code == 400
    assert "Cannot mark attendance before the event starts" in att_block.json()["detail"]

    att_manual_block = tc.post("/api/v1/staff/attendance/manual", json={"registration_id": reg_id})
    assert att_manual_block.status_code == 400
    assert "Cannot mark attendance before the event starts" in att_manual_block.json()["detail"]

    # 3. Past event auto-completes into `past` list and blocks new registrations
    ev_past = tc.post("/api/v1/admin/events", json={
        "title": "Yesterday Summit",
        "event_date": past_event,
        "is_paid": False,
        "is_published": True,
        "status": "open",
    }).json()
    assert ev_past["is_completed"] is True
    pub = tc.get("/api/v1/public/events").json()
    assert all(e["id"] != ev_past["id"] for e in pub["upcoming"])
    assert any(e["id"] == ev_past["id"] for e in pub["past"])
    assert tc.post(f"/api/v1/public/events/{ev_past['id']}/register", data={
        "full_name": "Late", "email": "late@test.in", "phone": "9999999997",
    }).status_code == 400

    # 4. Feedback blocked for upcoming event until admin triggers feedback_enabled=True
    tc.post("/api/v1/admin/auth/logout")
    assert tc.post("/api/v1/user/auth/login", json={"email": "arjun@test.in", "password": "ArjunPass@1"}).status_code == 200
    elig_locked = tc.get("/api/v1/user/feedback/eligibility").json()
    assert len(elig_locked) == 1
    assert elig_locked[0]["feedback_open"] is False
    assert elig_locked[0]["can_submit"] is False
    assert "Feedback opens" in elig_locked[0]["blocked_reason"]
    fb_locked = tc.post("/api/v1/user/feedback", json={
        "registration_id": reg_id,
        "is_anonymous": False,
        "overall_rating": 5,
        "speaker_rating": 5,
        "content_rating": 5,
        "organization_rating": 5,
        "comments": "Too early",
    })
    assert fb_locked.status_code == 403
    tc.post("/api/v1/user/auth/logout")

    # Admin enables feedback manually -> user can now submit
    assert tc.post("/api/v1/admin/auth/login", json={"email": "admin@test.in", "password": "AdminPass@1"}).status_code == 200
    patched = tc.patch(f"/api/v1/admin/events/{ev_upcoming['id']}", json={"feedback_enabled": True})
    assert patched.status_code == 200
    assert patched.json()["feedback_enabled"] is True
    tc.post("/api/v1/admin/auth/logout")

    assert tc.post("/api/v1/user/auth/login", json={"email": "arjun@test.in", "password": "ArjunPass@1"}).status_code == 200
    elig_open = tc.get("/api/v1/user/feedback/eligibility").json()
    assert elig_open[0]["feedback_open"] is True
    assert elig_open[0]["can_submit"] is True
    fb_open = tc.post("/api/v1/user/feedback", json={
        "registration_id": reg_id,
        "is_anonymous": False,
        "overall_rating": 5,
        "speaker_rating": 4,
        "content_rating": 5,
        "organization_rating": 4,
        "comments": "Great workshop!",
    })
    assert fb_open.status_code == 201
