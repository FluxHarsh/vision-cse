from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs, urlparse
import re

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.core.database import Base, get_db, normalize_database_url
from app.core.security import hash_password
from app.main import app
from app.models.auth import PasswordResetToken, StaffUser, User
from app.models.event import Event
from app.models.registration import Registration


def _setup_app():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False)

    def override_db():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_db
    with Session() as db:
        db.add_all(
            [
                StaffUser(
                    full_name="Admin Test",
                    email="admin@vcse.example",
                    password_hash=hash_password("AdminPass@123"),
                    role="admin",
                    is_active=True,
                ),
                StaffUser(
                    full_name="Mod Test",
                    email="mod@vcse.example",
                    password_hash=hash_password("ModPass@123"),
                    role="moderator",
                    is_active=True,
                ),
                User(
                    full_name="Student One",
                    email="student@vcse.example",
                    password_hash=hash_password("OldPass@123"),
                    is_active=True,
                    must_change_password=False,
                ),
            ]
        )
        db.commit()
    return TestClient(app), Session


def test_normalize_database_url():
    assert normalize_database_url("postgres://u:p@host:5432/db") == "postgresql+psycopg://u:p@host:5432/db"
    assert normalize_database_url("postgresql://u:p@host:5432/db") == "postgresql+psycopg://u:p@host:5432/db"
    assert normalize_database_url("sqlite:///./events.db") == "sqlite:///./events.db"


def test_forgot_and_reset_password_flow(monkeypatch):
    client, Session = _setup_app()
    captured_body: list[str] = []
    try:
        monkeypatch.setattr(settings, "mail_provider", "auto")
        monkeypatch.setattr(settings, "resend_api_key", "re_test_123")
        monkeypatch.setattr(settings, "mail_test_override_to", "")

        def fake_post(_url, **kwargs):
            captured_body.append(kwargs["json"]["text"])
            resp = MagicMock()
            resp.status_code = 200
            return resp

        with patch("app.services.mailer.httpx.post", side_effect=fake_post):
            # Unknown email returns generic 200 (no enumeration)
            r0 = client.post("/api/v1/user/auth/forgot-password", json={"email": "nobody@vcse.example"})
            assert r0.status_code == 200
            assert len(captured_body) == 0

            # Real email sends reset link
            r1 = client.post("/api/v1/user/auth/forgot-password", json={"email": "student@vcse.example"})
            assert r1.status_code == 200
            assert len(captured_body) == 1

        match = re.search(r"https?://[^\s]+/reset-password\?token=([A-Za-z0-9_-]+)", captured_body[0])
        assert match is not None
        raw_token = match.group(1)

        # DB stores only hash, never raw token
        with Session() as db:
            tok_row = db.scalar(select(PasswordResetToken))
            assert tok_row is not None
            assert tok_row.token_hash != raw_token

        # Reset succeeds
        r2 = client.post("/api/v1/user/auth/reset-password", json={"token": raw_token, "new_password": "NewStrongPassword@99"})
        assert r2.status_code == 200

        # Token cannot be reused
        r3 = client.post("/api/v1/user/auth/reset-password", json={"token": raw_token, "new_password": "AnotherPassword@99"})
        assert r3.status_code == 400

        # Old password rejected, new password accepted
        assert client.post("/api/v1/user/auth/login", json={"email": "student@vcse.example", "password": "OldPass@123"}).status_code == 401
        assert client.post("/api/v1/user/auth/login", json={"email": "student@vcse.example", "password": "NewStrongPassword@99"}).status_code == 200
    finally:
        app.dependency_overrides.clear()
        client.close()


def test_reg_close_at_announcements_and_broadcast_limit(monkeypatch):
    client, Session = _setup_app()
    try:
        yesterday = (datetime.now(timezone.utc).date() - timedelta(days=1)).isoformat()
        with Session() as db:
            student = db.scalar(select(User).where(User.email == "student@vcse.example"))
            ev = Event(
                title="Closed Deadline Event",
                summary="Test event",
                venue="Hall A",
                event_date="2027-01-15",
                reg_close_at=yesterday,
                max_capacity=50,
                is_paid=False,
                fee_inr=0,
                status="open",
                is_published=True,
                registrations_enabled=True,
            )
            db.add(ev)
            db.flush()
            db.add_all(
                [
                    Registration(
                        registration_code="VCSE-T1",
                        event_id=ev.id,
                        user_id=student.id,
                        full_name="Student One",
                        email="student@vcse.example",
                        status="confirmed",
                        qr_token="QR-VCSE-T1-AAAA",
                    ),
                    Registration(
                        registration_code="VCSE-T2",
                        event_id=ev.id,
                        user_id=None,
                        full_name="Pending One",
                        email="pending@vcse.example",
                        status="under_review",
                        qr_token="QR-VCSE-T2-BBBB",
                    ),
                ]
            )
            db.commit()
            ev_id = ev.id

        # Registration past reg_close_at is blocked (without leaking closing date publicly)
        reg_r = client.post(
            f"/api/v1/public/events/{ev_id}/register",
            data={"full_name": "Late User", "email": "late@vcse.example", "phone": "9876543210"},
        )
        assert reg_r.status_code == 400
        assert "closed" in reg_r.json()["detail"].lower()
        assert yesterday not in reg_r.json()["detail"]

        # Moderator cannot email announcements
        assert client.post("/api/v1/moderator/auth/login", json={"email": "mod@vcse.example", "password": "ModPass@123"}).status_code == 200
        mod_ann = client.post(
            "/api/v1/staff/announcements",
            json={"event_id": ev_id, "title": "Mod Notice", "body": "Hello", "send_email_now": True},
        )
        assert mod_ann.status_code == 403

        # Admin posts published & draft announcements
        assert client.post("/api/v1/admin/auth/login", json={"email": "admin@vcse.example", "password": "AdminPass@123"}).status_code == 200
        assert client.post(
            "/api/v1/staff/announcements",
            json={"event_id": ev_id, "title": "Public Update", "body": "See you at 9 AM", "is_published": True},
        ).status_code == 201
        assert client.post(
            "/api/v1/staff/announcements",
            json={"event_id": ev_id, "title": "Hidden Draft", "body": "Internal", "is_published": False},
        ).status_code == 201

        pub_anns = client.get(f"/api/v1/public/events/{ev_id}/announcements").json()
        assert len(pub_anns) == 1
        assert pub_anns[0]["title"] == "Public Update"

        # Broadcast to 'pending' resolves 'under_review' properly & respects daily soft limit = 1
        monkeypatch.setattr(settings, "mail_provider", "auto")
        monkeypatch.setattr(settings, "resend_api_key", "re_test_123")
        monkeypatch.setattr(settings, "mail_daily_soft_limit", 1)
        monkeypatch.setattr(settings, "mail_test_override_to", "")
        ok_resp = MagicMock()
        ok_resp.status_code = 200
        with patch("app.services.mailer.httpx.post", return_value=ok_resp):
            bc_pending = client.post(
                "/api/v1/admin/emails/broadcast",
                json={"event_id": ev_id, "audience": "pending", "subject": "Payment Pending", "message": "Hang tight!"},
            )
            assert bc_pending.status_code == 200
            assert bc_pending.json()["total_targets"] == 1
            assert bc_pending.json()["sent_count"] == 1

            # Second broadcast hits daily soft limit (0 remaining)
            bc_all = client.post(
                "/api/v1/admin/emails/broadcast",
                json={"event_id": ev_id, "audience": "all", "subject": "All Hands", "message": "Hi all"},
            )
            assert bc_all.status_code == 200
            assert bc_all.json()["sent_count"] == 0
            assert bc_all.json()["skipped_over_limit"] == 2
    finally:
        app.dependency_overrides.clear()
        client.close()
