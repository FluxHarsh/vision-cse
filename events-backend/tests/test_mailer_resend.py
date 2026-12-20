from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import hash_password
from app.main import app
from app.models.auth import StaffUser
from app.models.registration import EmailLog
from app.services.mailer import render_html_email, send_email


def _make_client_and_session():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(bind=engine, autoflush=False, autocommit=False)

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    with TestingSession() as db:
        db.add(
            StaffUser(
                full_name="Test Admin",
                email="admin@test.example",
                password_hash=hash_password("AdminPass@123"),
                role="admin",
                is_active=True,
            )
        )
        db.commit()

    return TestClient(app), TestingSession


def test_html_renderer_escapes_xss_and_shows_redirect_banner():
    html_out = render_html_email(
        "Payment <Approved>",
        "Hi <script>alert(1)</script>,\n\nRegistration ID: VCSE-001\nLogin Email: u@test.edu\nPassword: Secret!123",
        test_redirected_from="student@college.edu",
    )
    assert "<script>" not in html_out
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in html_out
    assert "TEST MODE REDIRECT" in html_out
    assert "student@college.edu" in html_out
    assert "VCSE-001" in html_out


def test_resend_send_redirect_and_password_redaction(monkeypatch):
    client, TestingSession = _make_client_and_session()
    try:
        monkeypatch.setattr(settings, "mail_provider", "auto")
        monkeypatch.setattr(settings, "resend_api_key", "re_test_key_123")
        monkeypatch.setattr(settings, "mail_from", "Vision CSE Events <onboarding@resend.dev>")
        monkeypatch.setattr(settings, "mail_reply_to", "sanaklpshelke48@gmail.com")
        monkeypatch.setattr(settings, "mail_test_override_to", "sanaklpshelke48@gmail.com")

        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.json.return_value = {"id": "email_123"}

        with patch("app.services.mailer.httpx.post", return_value=fake_resp) as mock_post:
            with TestingSession() as db:
                mode = send_email(
                    db,
                    recipient_email="alice@college.edu",
                    subject="Payment Approved",
                    body_text="Login Email: alice@college.edu\nPassword: SuperSecretPassword99",
                    email_type="payment_approved_password",
                    contains_secret=True,
                )
                assert mode == "resend"
                log = db.scalar(select(EmailLog))
                assert log is not None
                assert log.recipient_email == "alice@college.edu"
                assert log.delivery_mode == "resend"
                assert "SuperSecretPassword99" not in log.subject
                assert "SuperSecretPassword99" not in log.error_message

            assert mock_post.called
            sent_json = mock_post.call_args.kwargs["json"]
            assert sent_json["to"] == ["sanaklpshelke48@gmail.com"]
            assert sent_json["reply_to"] == "sanaklpshelke48@gmail.com"
            assert sent_json["subject"] == "[TEST -> alice@college.edu] Payment Approved"
            assert "TEST MODE REDIRECT" in sent_json["html"]
    finally:
        app.dependency_overrides.clear()
        client.close()


def test_resend_error_handling_and_email_endpoints(monkeypatch):
    client, _TestingSession = _make_client_and_session()
    try:
        monkeypatch.setattr(settings, "mail_provider", "auto")
        monkeypatch.setattr(settings, "resend_api_key", "re_test_key_123")
        monkeypatch.setattr(settings, "mail_test_override_to", "sanaklpshelke48@gmail.com")
        monkeypatch.setattr(settings, "mail_reply_to", "sanaklpshelke48@gmail.com")

        # Login as admin
        r = client.post("/api/v1/admin/auth/login", json={"email": "admin@test.example", "password": "AdminPass@123"})
        assert r.status_code == 200

        # Check status endpoint
        st = client.get("/api/v1/staff/emails/status")
        assert st.status_code == 200
        st_data = st.json()
        assert st_data["provider"] == "resend"
        assert st_data["test_override_active"] is True
        assert st_data["sent_today_utc"] == 0
        assert st_data["daily_soft_limit"] == 100

        # Simulate Resend 429 rate-limit error
        err_resp = MagicMock()
        err_resp.status_code = 429
        err_resp.json.return_value = {"name": "daily_quota_exceeded", "message": "Daily email sending quota exceeded."}

        with patch("app.services.mailer.httpx.post", return_value=err_resp):
            test_r = client.post("/api/v1/admin/emails/test", json={})
            assert test_r.status_code == 200
            assert test_r.json()["delivery_mode"] == "failed"

        logs = client.get("/api/v1/staff/emails/logs")
        assert logs.status_code == 200
        assert len(logs.json()) == 1
        assert logs.json()[0]["delivery_mode"] == "failed"
        assert "daily_quota_exceeded" in logs.json()[0]["error_message"]
    finally:
        app.dependency_overrides.clear()
        client.close()
