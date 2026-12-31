import io
import json
import re
from datetime import timedelta
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import create_engine, inspect, select, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, ensure_schema_migrations, get_db
from app.core.security import _failed_attempts, hash_password
from app.main import app
from app.models.auth import StaffUser
from app.models.registration import EmailLog, PaymentSubmission, Registration
from app.modules.attendance import router as att_router
from app.modules.certificates import router as cert_router
from app.modules.events import router as events_router
from app.modules.registrations import router as reg_router
from app.services.event_lifecycle import today_ist
from app.services.manit_verification import clear_verification_throttle


def _png_bytes(color=(30, 60, 120), size=(240, 160)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


@pytest.fixture()
def env(tmp_path, monkeypatch):
    _failed_attempts.clear()
    clear_verification_throttle()

    ev_dir = tmp_path / "events"
    pay_dir = tmp_path / "payments"
    tpl_dir = tmp_path / "cert_tpl"
    pdf_dir = tmp_path / "cert_pdf"
    for d in (ev_dir, pay_dir, tpl_dir, pdf_dir):
        d.mkdir(parents=True, exist_ok=True)

    monkeypatch.setattr(events_router, "UPLOAD_DIR", ev_dir)
    monkeypatch.setattr(reg_router, "PRIVATE_PAYMENTS_DIR", pay_dir)
    monkeypatch.setattr(cert_router, "TEMPLATE_DIR", tpl_dir)
    monkeypatch.setattr(cert_router, "PDF_DIR", pdf_dir)

    sent_emails: list[dict] = []

    def _spy_send(db, **kwargs):
        sent_emails.append(dict(kwargs))
        db.add(
            EmailLog(
                event_id=kwargs.get("event_id"),
                recipient_email=kwargs["recipient_email"],
                email_type=kwargs["email_type"],
                subject=kwargs["subject"][:255],
                delivery_mode="console_dev",
                error_message="",
            )
        )
        db.commit()
        return "console_dev"

    monkeypatch.setattr(reg_router, "send_email", _spy_send)
    monkeypatch.setattr(cert_router, "send_email", _spy_send)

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
            StaffUser(full_name="Admin One", email="admin@visioncse.in", password_hash=hash_password("Admin@12345"), role="admin"),
            StaffUser(full_name="Mod One", email="mod@visioncse.in", password_hash=hash_password("Mod@123456"), role="moderator"),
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
        yield tc, TestingSession, sent_emails
    app.dependency_overrides.clear()


def _extract_otp_and_link(body_text: str) -> tuple[str, str]:
    otp_m = re.search(r"Verification Code:\s*([0-9]{6})", body_text)
    url_m = re.search(r"(https?://\S+/register/manit\?token=[^\s]+)", body_text)
    assert otp_m and url_m
    token = parse_qs(urlparse(url_m.group(1)).query)["token"][0]
    return otp_m.group(1), token


def test_multiday_attendance_gate_filters_exports_and_certificates(env, monkeypatch):
    tc, Session, sent_emails = env
    day1 = today_ist()
    day2 = day1 + timedelta(days=1)
    before_day = day1 - timedelta(days=1)
    after_day = day2 + timedelta(days=1)

    # Admin creates a 2-day workshop starting today
    tc.post("/api/v1/admin/auth/login", json={"email": "admin@visioncse.in", "password": "Admin@12345"})
    ev = tc.post(
        "/api/v1/admin/events",
        json={
            "title": "Two-Day Systems Workshop",
            "event_date": f"{day1.isoformat()} to {day2.isoformat()}",
            "is_paid": False,
            "free_for_manit": True,
            "status": "open",
            "is_active": True,
            "is_published": True,
        },
    ).json()
    ev_id = ev["id"]

    # Upload cert template for certificate toggle verification
    tpl_r = tc.post(
        "/api/v1/admin/certificates/template",
        data={"event_id": ev_id},
        files={"file": ("tpl.png", _png_bytes((240, 240, 240), (600, 400)), "image/png")},
    )
    assert tpl_r.status_code == 200
    tc.post("/api/v1/admin/auth/logout")

    # 1 MANIT student + 1 Non-MANIT student register
    assert tc.post(
        f"/api/v1/public/events/{ev_id}/manit/request-verification",
        json={"scholar_number": "231112101"},
    ).status_code == 200
    otp1, _ = _extract_otp_and_link(sent_emails[-1]["body_text"])
    proof1 = tc.post(
        f"/api/v1/public/events/{ev_id}/manit/verify-otp",
        json={"email": "231112101@stu.manit.ac.in", "otp": otp1},
    ).json()["verification_token"]
    m_reg = tc.post(
        f"/api/v1/public/events/{ev_id}/manit/register",
        json={"verification_token": proof1, "full_name": "Meera MANIT", "phone": "9876543210"},
    )
    assert m_reg.status_code == 201, m_reg.text

    o_reg = tc.post(
        f"/api/v1/public/events/{ev_id}/register",
        data={"full_name": "Omar Outside", "email": "omar@other.edu", "phone": "9876543211"},
    )
    assert o_reg.status_code == 201, o_reg.text

    with Session() as db:
        meera = db.scalar(select(Registration).where(Registration.email == "231112101@stu.manit.ac.in"))
        omar = db.scalar(select(Registration).where(Registration.email == "omar@other.edu"))
        meera_id, meera_qr = meera.id, meera.qr_token
        omar_id, omar_qr = omar.id, omar.qr_token

    tc.post("/api/v1/moderator/auth/login", json={"email": "mod@visioncse.in", "password": "Mod@123456"})

    # BEFORE Day 1 -> gate closed (400)
    monkeypatch.setattr(att_router, "today_ist", lambda: before_day)
    pre_sum = tc.get(f"/api/v1/staff/attendance?event_id={ev_id}").json()
    assert pre_sum["gate_open"] is False and pre_sum["gate_state"] == "not_started"
    assert tc.post("/api/v1/staff/attendance/scan", json={"qr_token": meera_qr}).status_code == 400
    assert tc.post("/api/v1/staff/attendance/manual", json={"registration_id": meera_id}).status_code == 400

    # DAY 1 -> gate open! Both Meera and Omar check in
    monkeypatch.setattr(att_router, "today_ist", lambda: day1)
    d1_sum = tc.get(f"/api/v1/staff/attendance?event_id={ev_id}").json()
    assert d1_sum["gate_open"] is True and d1_sum["gate_state"] == "open"
    assert d1_sum["selected_date"] == day1.isoformat()
    assert len(d1_sum["event_days"]) == 2

    s_m1 = tc.post("/api/v1/staff/attendance/scan", json={"qr_token": meera_qr, "event_id": ev_id})
    assert s_m1.status_code == 201 and s_m1.json()["entry"]["attendance_date"] == day1.isoformat()
    # Duplicate on Day 1 blocked (409)
    assert tc.post("/api/v1/staff/attendance/scan", json={"qr_token": meera_qr, "event_id": ev_id}).status_code == 409
    assert tc.post("/api/v1/staff/attendance/manual", json={"registration_id": omar_id}).status_code == 201

    # DAY 2 -> automatically opens as fresh day! Only Meera attends Day 2
    monkeypatch.setattr(att_router, "today_ist", lambda: day2)
    d2_sum = tc.get(f"/api/v1/staff/attendance?event_id={ev_id}").json()
    assert d2_sum["selected_date"] == day2.isoformat()
    assert d2_sum["present_count"] == 0 and d2_sum["absent_count"] == 2
    s_m2 = tc.post("/api/v1/staff/attendance/scan", json={"qr_token": meera_qr, "event_id": ev_id})
    assert s_m2.status_code == 201 and s_m2.json()["entry"]["attendance_date"] == day2.isoformat()
    assert tc.post("/api/v1/staff/attendance/scan", json={"qr_token": meera_qr, "event_id": ev_id}).status_code == 409

    # AFTER Day 2 -> read-only history (400 on scan), All Days Summary shows Meera=All Days, Omar=Partial
    monkeypatch.setattr(att_router, "today_ist", lambda: after_day)
    post_sum = tc.get(f"/api/v1/staff/attendance?event_id={ev_id}&date=all").json()
    assert post_sum["gate_open"] is False and post_sum["gate_state"] == "ended"
    assert post_sum["all_days_present_count"] == 1
    assert post_sum["manit_count"] == 1 and post_sum["outside_count"] == 1
    assert tc.post("/api/v1/staff/attendance/scan", json={"qr_token": omar_qr}).status_code == 400

    # Filters work
    assert len(tc.get(f"/api/v1/staff/attendance?event_id={ev_id}&date=all&filter=all_days").json()["records"]) == 1
    assert len(tc.get(f"/api/v1/staff/attendance?event_id={ev_id}&date=all&filter=partial").json()["records"]) == 1
    assert tc.get(f"/api/v1/staff/attendance?event_id={ev_id}&date=all&participant_type=manit").json()["records"][0]["full_name"] == "Meera MANIT"
    assert tc.get(f"/api/v1/staff/attendance?event_id={ev_id}&date=all&participant_type=outside").json()["records"][0]["full_name"] == "Omar Outside"

    # Separate CSV exports
    csv_manit = tc.get(f"/api/v1/staff/attendance/export?event_id={ev_id}&date=all&participant_type=manit")
    assert csv_manit.status_code == 200 and "attendance-manit" in csv_manit.headers["content-disposition"]
    assert "Meera MANIT" in csv_manit.text and "Omar Outside" not in csv_manit.text
    assert f"Day 1 ({day1.isoformat()})" in csv_manit.text and f"Day 2 ({day2.isoformat()})" in csv_manit.text

    csv_out = tc.get(f"/api/v1/staff/attendance/export?event_id={ev_id}&date=all&participant_type=outside")
    assert "attendance-non-manit" in csv_out.headers["content-disposition"]
    assert "Omar Outside" in csv_out.text and "Meera MANIT" not in csv_out.text

    csv_all_days = tc.get(f"/api/v1/staff/attendance/export?event_id={ev_id}&date=all&filter=all_days")
    assert "Meera MANIT" in csv_all_days.text and "Omar Outside" not in csv_all_days.text
    assert "Yes" in csv_all_days.text

    # Unmark Day 1 for Meera leaves Day 2 intact!
    assert tc.delete(f"/api/v1/staff/attendance/{meera_id}?date={day1.isoformat()}").status_code == 200
    d1_after = tc.get(f"/api/v1/staff/attendance?event_id={ev_id}&date={day1.isoformat()}").json()
    d2_after = tc.get(f"/api/v1/staff/attendance?event_id={ev_id}&date={day2.isoformat()}").json()
    assert next(r for r in d1_after["records"] if r["registration_id"] == meera_id)["is_present"] is False
    assert next(r for r in d2_after["records"] if r["registration_id"] == meera_id)["is_present"] is True
    # Re-mark Day 1 so certificate test has Meera=2 days, Omar=1 day
    monkeypatch.setattr(att_router, "today_ist", lambda: day1)
    assert tc.post("/api/v1/staff/attendance/manual", json={"registration_id": meera_id}).status_code == 201
    tc.post("/api/v1/moderator/auth/logout")

    # Certificates toggle: any-day=2 vs all-days=1
    tc.post("/api/v1/admin/auth/login", json={"email": "admin@visioncse.in", "password": "Admin@12345"})
    ov_any = tc.get(f"/api/v1/admin/certificates?event_id={ev_id}&require_all_days=false").json()
    assert ov_any["eligible_count"] == 2 and ov_any["eligible_any_day_count"] == 2 and ov_any["eligible_all_days_count"] == 1
    assert ov_any["total_event_days"] == 2

    ov_all = tc.get(f"/api/v1/admin/certificates?event_id={ev_id}&require_all_days=true").json()
    assert ov_all["eligible_count"] == 1

    gen_all = tc.post(
        "/api/v1/admin/certificates/generate",
        json={"event_id": ev_id, "require_all_days": True},
    ).json()
    assert gen_all["generated_count"] == 1 and gen_all["total_eligible"] == 1


def test_manit_paid_constant_fee_secrecy_and_approval(env):
    tc, Session, sent_emails = env
    png = _png_bytes()

    # Admin creates event with PAID constant MANIT fee (₹149) + separate UPI ID + QR
    tc.post("/api/v1/admin/auth/login", json={"email": "admin@visioncse.in", "password": "Admin@12345"})
    ev = tc.post(
        "/api/v1/admin/events",
        json={
            "title": "Paid MANIT Hackathon",
            "event_date": today_ist().isoformat(),
            "is_paid": True,
            "fee_inr": 399,
            "upi_id": "outside@upi",
            "free_for_manit": True,
            "manit_is_paid": True,
            "manit_fee_inr": 149,
            "manit_upi_id": "manit-fee@upi",
            "status": "open",
            "is_active": True,
            "is_published": True,
        },
    ).json()
    ev_id = ev["id"]
    qr_up = tc.post(
        f"/api/v1/admin/events/{ev_id}/manit-upi-qr",
        files={"file": ("manit_qr.png", png, "image/png")},
    )
    assert qr_up.status_code == 200
    assert qr_up.json()["manit_upi_qr_url"] is not None
    assert qr_up.json()["manit_fee_inr"] == 149
    tc.post("/api/v1/admin/auth/logout")

    # PRE-OTP SECRECY: all public endpoints hide MANIT fee, UPI ID, and QR!
    pub_card = tc.get("/api/v1/public/events").json()["upcoming"][0]
    pub_active = tc.get("/api/v1/public/events/active").json()
    pub_detail = tc.get(f"/api/v1/public/events/{ev_id}").json()
    for obj in (pub_card, pub_active, pub_detail):
        assert obj["manit_is_paid"] is False
        assert obj["manit_fee_inr"] == 0
        assert obj["manit_upi_id"] == ""
        assert obj["manit_upi_qr_url"] is None

    # Verify @stu.manit.ac.in OTP -> pricing is NOW revealed!
    assert tc.post(
        f"/api/v1/public/events/{ev_id}/manit/request-verification",
        json={"scholar_number": "241112009"},
    ).status_code == 200
    otp, _ = _extract_otp_and_link(sent_emails[-1]["body_text"])
    ver = tc.post(
        f"/api/v1/public/events/{ev_id}/manit/verify-otp",
        json={"email": "241112009@stu.manit.ac.in", "otp": otp},
    ).json()
    assert ver["manit_is_paid"] is True
    assert ver["manit_fee_inr"] == 149
    assert ver["manit_upi_id"] == "manit-fee@upi"
    assert ver["manit_upi_qr_url"] is not None
    proof = ver["verification_token"]

    # Free /manit/register endpoint is blocked when MANIT is paid
    assert tc.post(
        f"/api/v1/public/events/{ev_id}/manit/register",
        json={"verification_token": proof, "full_name": "Paid Attempt", "phone": "9876543210"},
    ).status_code == 400

    # Paid endpoint rejects missing screenshot (422), teams (400), coupons (400)
    assert tc.post(
        f"/api/v1/public/events/{ev_id}/manit/register-paid",
        data={"verification_token": proof, "full_name": "Kavya", "phone": "9876543210"},
    ).status_code == 422

    assert tc.post(
        f"/api/v1/public/events/{ev_id}/manit/register-paid",
        data={
            "verification_token": proof,
            "full_name": "Kavya",
            "phone": "9876543210",
            "team_name": "No Team Allowed",
            "team_members_json": json.dumps([{"name": "Friend", "email": "f@stu.manit.ac.in", "phone": "9999999999"}]),
        },
        files={"screenshot": ("pay.png", png, "image/png")},
    ).status_code == 400

    assert tc.post(
        f"/api/v1/public/events/{ev_id}/manit/register-paid",
        data={
            "verification_token": proof,
            "full_name": "Kavya",
            "phone": "9876543210",
            "coupon_code": "TRYDISC",
        },
        files={"screenshot": ("pay.png", png, "image/png")},
    ).status_code == 400

    # Valid paid MANIT submission -> under_review + PaymentSubmission
    ok = tc.post(
        f"/api/v1/public/events/{ev_id}/manit/register-paid",
        data={
            "verification_token": proof,
            "full_name": "Kavya Sharma",
            "phone": "9876543210",
        },
        files={"screenshot": ("pay.png", png, "image/png")},
    )
    assert ok.status_code == 201, ok.text
    rdata = ok.json()
    assert rdata["status"] == "under_review"
    assert rdata["final_amount_inr"] == 149
    assert rdata["participant_type"] == "manit"
    assert rdata["qr_token"] == ""

    # Status lookup returns MANIT UPI ID & MANIT QR URL
    st = tc.get(
        "/api/v1/public/registrations/status",
        params={"code": rdata["registration_code"], "email": "241112009@stu.manit.ac.in"},
    ).json()
    assert st["upi_id"] == "manit-fee@upi"
    assert st["upi_qr_url"] == ver["manit_upi_qr_url"]

    # Moderator approves payment -> confirms registration!
    with Session() as db:
        pay = db.scalar(select(PaymentSubmission).where(PaymentSubmission.event_id == ev_id))
        assert pay is not None and pay.amount_inr == 149
        pay_id = pay.id

    tc.post("/api/v1/moderator/auth/login", json={"email": "mod@visioncse.in", "password": "Mod@123456"})
    app_r = tc.post(f"/api/v1/staff/payments/{pay_id}/approve")
    assert app_r.status_code == 200, app_r.text

    with Session() as db:
        reg = db.scalar(select(Registration).where(Registration.registration_code == rdata["registration_code"]))
        assert reg.status == "confirmed" and reg.qr_token


def test_legacy_sqlite_attendance_and_manit_migration():
    eng = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool, future=True)
    with eng.begin() as conn:
        conn.execute(text("CREATE TABLE events (id VARCHAR(36) PRIMARY KEY, title VARCHAR(200))"))
        conn.execute(text("CREATE TABLE registrations (id VARCHAR(36) PRIMARY KEY, email VARCHAR(255))"))
        conn.execute(
            text(
                """
                CREATE TABLE attendance_records (
                    id VARCHAR(36) PRIMARY KEY,
                    event_id VARCHAR(36) NOT NULL,
                    registration_id VARCHAR(36) NOT NULL,
                    method VARCHAR(16) NOT NULL DEFAULT 'qr',
                    marked_by_id VARCHAR(36),
                    marked_by_name VARCHAR(120) NOT NULL DEFAULT 'Staff',
                    marked_at DATETIME NOT NULL,
                    CONSTRAINT uq_attendance_event_reg UNIQUE (event_id, registration_id)
                )
                """
            )
        )
        conn.execute(text("INSERT INTO events (id, title) VALUES ('e1', 'Old Workshop')"))
        conn.execute(text("INSERT INTO registrations (id, email) VALUES ('r1', 'a@b.com')"))
        conn.execute(
            text(
                """
                INSERT INTO attendance_records (id, event_id, registration_id, method, marked_by_name, marked_at)
                VALUES ('a1', 'e1', 'r1', 'qr', 'Admin', '2026-12-30 20:00:00')
                """
            )
        )

    ensure_schema_migrations(eng)
    ensure_schema_migrations(eng)  # idempotent!

    insp = inspect(eng)
    ev_cols = {c["name"] for c in insp.get_columns("events")}
    assert {"manit_is_paid", "manit_fee_inr", "manit_upi_id", "manit_upi_qr_filename"}.issubset(ev_cols)

    att_cols = {c["name"] for c in insp.get_columns("attendance_records")}
    assert "attendance_date" in att_cols

    uqs = insp.get_unique_constraints("attendance_records")
    assert any(set(uq["column_names"]) == {"event_id", "registration_id", "attendance_date"} for uq in uqs)

    with eng.connect() as conn:
        # 2026-12-30 20:00 UTC -> 2026-12-31 01:30 IST!
        assert conn.execute(text("SELECT attendance_date FROM attendance_records WHERE id='a1'")).scalar() == "2026-12-31"
