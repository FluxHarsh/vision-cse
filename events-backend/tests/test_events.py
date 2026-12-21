import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import _failed_attempts, hash_password
from app.main import app
from app.models.auth import StaffUser, User
from app.modules.events import router as events_router


@pytest.fixture()
def client(tmp_path, monkeypatch):
    _failed_attempts.clear()
    monkeypatch.setattr(events_router, "UPLOAD_DIR", tmp_path)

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
            User(full_name="User One", email="user1@manit.edu", password_hash=hash_password("UserOne@2026")),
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
        yield tc
    app.dependency_overrides.clear()


def test_non_admin_blocked_from_event_management(client):
    assert client.post("/api/v1/admin/events", json={"title": "Hack"}).status_code == 401

    client.post("/api/v1/moderator/auth/login", json={"email": "mod1@visioncse.in", "password": "ModOne@2026"})
    assert client.get("/api/v1/admin/events").status_code == 401
    assert client.post("/api/v1/admin/events", json={"title": "Mod Event"}).status_code == 401
    client.post("/api/v1/moderator/auth/logout")

    client.post("/api/v1/user/auth/login", json={"email": "user1@manit.edu", "password": "UserOne@2026"})
    assert client.post("/api/v1/admin/events", json={"title": "User Event"}).status_code == 401


def test_admin_create_activate_archive_upload_and_public_cards(client):
    assert client.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"}).status_code == 200

    # Create Event 1 (paid, active)
    r1 = client.post("/api/v1/admin/events", json={
        "title": "Vision AI Bootcamp",
        "summary": "2-day hands-on workshop",
        "description": "Full workshop details.",
        "venue": "Seminar Hall B",
        "event_date": "2027-01-16",
        "event_time": "10:00 AM - 04:00 PM",
        "is_paid": True,
        "fee_inr": 299,
        "max_capacity": 120,
        "upi_id": "visioncse@sbi",
        "coordinators": ["Aarav Sharma", "Priya Verma"],
        "custom_fields": [{"key": "scholar_number", "label": "Scholar Number", "type": "text", "required": True}],
        "status": "open",
        "is_active": True,
        "is_published": True,
    })
    assert r1.status_code == 201, r1.text
    e1 = r1.json()
    assert e1["is_active"] is True
    assert e1["fee_inr"] == 299

    # Upload banner & UPI QR (fake PNG header)
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"0" * 32
    up_qr = client.post(f"/api/v1/admin/events/{e1['id']}/upi-qr", files={"file": ("qr.png", png_bytes, "image/png")})
    assert up_qr.status_code == 200
    qr_url = up_qr.json()["upi_qr_url"]
    assert qr_url and client.get(qr_url).status_code == 200

    up_banner = client.post(f"/api/v1/admin/events/{e1['id']}/banner", files={"file": ("banner.png", png_bytes, "image/png")})
    assert up_banner.status_code == 200
    assert up_banner.json()["banner_url"]

    # Reject unsafe file extension & path traversal on media endpoint
    assert client.post(f"/api/v1/admin/events/{e1['id']}/upi-qr", files={"file": ("evil.exe", b"abc", "application/octet-stream")}).status_code == 400
    assert client.get("/api/v1/public/media/..%2F..%2Fevents.db").status_code in (400, 404)

    # Create Event 2 as active -> MUST deactivate Event 1 (single active event rule)
    r2 = client.post("/api/v1/admin/events", json={"title": "Cloud Sprint", "is_paid": False, "fee_inr": 500, "is_active": True, "status": "upcoming"})
    assert r2.status_code == 201
    e2 = r2.json()
    assert e2["fee_inr"] == 0  # Free event normalizes fee to 0
    assert client.get(f"/api/v1/admin/events/{e1['id']}").json()["is_active"] is False

    # Archive Event 1 -> moves to `past` on public endpoint
    assert client.post(f"/api/v1/admin/events/{e1['id']}/archive").status_code == 200
    pub = client.get("/api/v1/public/events").json()
    assert [x["id"] for x in pub["upcoming"]] == [e2["id"]]
    assert [x["id"] for x in pub["past"]] == [e1["id"]]

    # Public detail works
    detail = client.get(f"/api/v1/public/events/{e1['id']}")
    assert detail.status_code == 200
    assert detail.json()["custom_fields"][0]["key"] == "scholar_number"

    # Delete Event 2
    assert client.delete(f"/api/v1/admin/events/{e2['id']}").status_code == 200
    assert client.get("/api/v1/public/events").json()["upcoming"] == []
