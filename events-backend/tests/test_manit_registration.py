import json
import re
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, select, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, ensure_schema_migrations, get_db
from app.core.security import _failed_attempts, hash_password
from app.main import app
from app.models.auth import StaffUser, User
from app.models.registration import EmailLog, ManitEmailVerification, Registration
from app.modules.registrations import router as reg_router
from app.services.mailer import render_html_email
from app.services.manit_verification import clear_verification_throttle


@pytest.fixture()
def env(tmp_path, monkeypatch):
    _failed_attempts.clear()
    clear_verification_throttle()
    monkeypatch.setattr(reg_router, "PRIVATE_PAYMENTS_DIR", tmp_path)

    sent_emails: list[dict] = []

    def _capture_send_email(db, **kwargs):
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

    monkeypatch.setattr(reg_router, "send_email", _capture_send_email)

    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    TestingSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    Base.metadata.create_all(bind=engine)

    with TestingSession() as db:
        db.add(
            StaffUser(
                full_name="Admin One",
                email="admin1@visioncse.in",
                password_hash=hash_password("AdminOne@2026"),
                role="admin",
            )
        )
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


def _create_paid_manit_free_event(tc: TestClient, *, free_for_manit=True, mode="individual", title="AI Workshop 2026"):
    tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"})
    res = tc.post(
        "/api/v1/admin/events",
        json={
            "title": title,
            "is_paid": True,
            "fee_inr": 250,
            "free_for_manit": free_for_manit,
            "registration_mode": mode,
            "max_team_size": 4 if mode == "team" else 1,
            "max_capacity": 50,
            "upi_id": "visioncse@sbi",
            "custom_fields": [{"key": "branch", "label": "Branch", "type": "text", "required": True}],
            "status": "open",
            "is_active": True,
            "is_published": True,
        },
    )
    assert res.status_code == 201, res.text
    ev = res.json()
    tc.post("/api/v1/admin/auth/logout")
    return ev


def _extract_otp_and_token(body_text: str) -> tuple[str, str]:
    otp_match = re.search(r"Verification Code:\s*([0-9]{6})", body_text)
    url_match = re.search(r"(https?://\S+/register/manit\?token=[^\s]+)", body_text)
    assert otp_match is not None, f"OTP missing from email body: {body_text}"
    assert url_match is not None, f"Direct link missing from email body: {body_text}"
    qs = parse_qs(urlparse(url_match.group(1)).query)
    return otp_match.group(1), qs["token"][0]


def test_manit_validation_otp_and_link_flows(env):
    tc, Session, sent_emails = env
    ev = _create_paid_manit_free_event(tc, free_for_manit=True)
    assert ev["free_for_manit"] is True
    assert ev["manit_register_path"] == f"/events/{ev['id']}/register/manit"

    # Active event lookup endpoint works
    active_res = tc.get("/api/v1/public/events/active")
    assert active_res.status_code == 200
    assert active_res.json()["id"] == ev["id"]

    # Strict email / scholar number validation
    bad_payloads = [
        {"email": "student@gmail.com"},
        {"email": "student@manit.ac.in"},
        {"email": "231112001@stu.manit.ac.in.evil.com"},
        {"email": "john.doe@stu.manit.ac.in"},
        {"email": "123@stu.manit.ac.in"},
        {"scholar_number": "231112001", "email": "231112099@stu.manit.ac.in"},
    ]
    for bad in bad_payloads:
        r = tc.post(f"/api/v1/public/events/{ev['id']}/manit/request-verification", json=bad)
        assert r.status_code == 400, f"Expected 400 for {bad}, got {r.status_code}: {r.text}"

    # Valid scholar number triggers OTP + magic link email (secrets NOT in response or DB plaintext)
    req_r = tc.post(
        f"/api/v1/public/events/{ev['id']}/manit/request-verification",
        json={"scholar_number": "231112001"},
    )
    assert req_r.status_code == 200, req_r.text
    req_data = req_r.json()
    assert req_data["email"] == "231112001@stu.manit.ac.in"
    assert req_data["scholar_number"] == "231112001"
    assert "otp" not in req_data and "token" not in req_data

    # Immediate resend is blocked by cooldown
    cooldown_r = tc.post(
        f"/api/v1/public/events/{ev['id']}/manit/request-verification",
        json={"scholar_number": "231112001"},
    )
    assert cooldown_r.status_code == 429

    # Extract OTP + direct token from sent email spy
    verif_mail = sent_emails[-1]
    assert verif_mail["recipient_email"] == "231112001@stu.manit.ac.in"
    assert verif_mail["contains_secret"] is True
    assert verif_mail["action_label"] == "Verify MANIT Email & Continue"
    otp_code, raw_token = _extract_otp_and_token(verif_mail["body_text"])

    # DB stores ONLY hashes (never raw OTP or raw token)
    with Session() as db:
        ch = db.scalar(select(ManitEmailVerification).where(ManitEmailVerification.scholar_number == "231112001"))
        assert ch is not None
        assert ch.otp_hash != otp_code
        assert ch.link_token_hash != raw_token

    # Wrong OTP decrements remaining attempts
    wrong_otp = "000000" if otp_code != "000000" else "999999"
    bad_otp_r = tc.post(
        f"/api/v1/public/events/{ev['id']}/manit/verify-otp",
        json={"email": "231112001@stu.manit.ac.in", "otp": wrong_otp},
    )
    assert bad_otp_r.status_code == 400
    assert "4 attempt" in bad_otp_r.json()["detail"]

    # Correct OTP returns proof token
    ok_otp_r = tc.post(
        f"/api/v1/public/events/{ev['id']}/manit/verify-otp",
        json={"email": "231112001@stu.manit.ac.in", "otp": otp_code},
    )
    assert ok_otp_r.status_code == 200, ok_otp_r.text
    proof_token = ok_otp_r.json()["verification_token"]

    # Complete FREE MANIT registration (₹0, instant confirmation, NO screenshot)
    reg_r = tc.post(
        f"/api/v1/public/events/{ev['id']}/manit/register",
        json={
            "verification_token": proof_token,
            "full_name": "Aarav Verma",
            "phone": "9876543210",
            "custom_answers": {"branch": "CSE"},
        },
    )
    assert reg_r.status_code == 201, reg_r.text
    reg_data = reg_r.json()
    assert reg_data["final_amount_inr"] == 0
    assert reg_data["status"] == "confirmed"
    assert reg_data["participant_type"] == "manit"
    assert reg_data["scholar_number"] == "231112001"
    assert reg_data["email"] == "231112001@stu.manit.ac.in"

    # Proof token AND magic link cannot be replayed after registration
    replay_reg = tc.post(
        f"/api/v1/public/events/{ev['id']}/manit/register",
        json={"verification_token": proof_token, "full_name": "Evil Replay", "custom_answers": {"branch": "CSE"}},
    )
    assert replay_reg.status_code == 400
    replay_link = tc.post(f"/api/v1/public/events/{ev['id']}/manit/verify-link", json={"token": raw_token})
    assert replay_link.status_code == 400

    # User account was created with Argon2id hash & confirmation email queued
    with Session() as db:
        u = db.scalar(select(User).where(User.email == "231112001@stu.manit.ac.in"))
        assert u is not None and u.password_hash.startswith("$argon2id$")
        saved_reg = db.scalar(select(Registration).where(Registration.scholar_number == "231112001"))
        assert saved_reg is not None and saved_reg.is_manit_verified is True and saved_reg.discount_amount_inr == 250

    # Duplicate scholar number blocked
    dup_r = tc.post(
        f"/api/v1/public/events/{ev['id']}/manit/request-verification",
        json={"email": "231112001@stu.manit.ac.in"},
    )
    assert dup_r.status_code == 409

    # === Second student uses DIRECT MAGIC LINK flow ===
    req2 = tc.post(
        f"/api/v1/public/events/{ev['id']}/manit/request-verification",
        json={"email": "2411201023@stu.manit.ac.in"},
    )
    assert req2.status_code == 200
    _, raw_link_2 = _extract_otp_and_token(sent_emails[-1]["body_text"])

    # Verify link works (and re-opening link before completing registration also succeeds)
    link_ok = tc.post(f"/api/v1/public/events/{ev['id']}/manit/verify-link", json={"token": raw_link_2})
    assert link_ok.status_code == 200
    proof2 = link_ok.json()["verification_token"]

    reg2 = tc.post(
        f"/api/v1/public/events/{ev['id']}/manit/register",
        json={
            "verification_token": proof2,
            "full_name": "Priya Nair",
            "phone": "9988776655",
            "custom_answers": {"branch": "MDS"},
        },
    )
    assert reg2.status_code == 201, reg2.text
    assert reg2.json()["final_amount_inr"] == 0
    assert reg2.json()["scholar_number"] == "2411201023"

    # === Outside student CANNOT bypass payment by typing a @stu.manit.ac.in email on regular route ===
    bypass_attempt = tc.post(
        f"/api/v1/public/events/{ev['id']}/register",
        data={
            "full_name": "Fake MANIT",
            "email": "251112999@stu.manit.ac.in",
            "phone": "9000000000",
            "custom_answers_json": json.dumps({"branch": "CSE"}),
        },
    )
    assert bypass_attempt.status_code == 400  # Screenshot required!

    # Outside student WITH screenshot gets charged full fee (₹250) and marked 'outside'
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"1" * 40
    outside_r = tc.post(
        f"/api/v1/public/events/{ev['id']}/register",
        data={
            "full_name": "Rohan Outside",
            "email": "rohan@othercollege.edu",
            "phone": "9111111111",
            "custom_answers_json": json.dumps({"branch": "IT"}),
        },
        files={"screenshot": ("pay.png", png_bytes, "image/png")},
    )
    assert outside_r.status_code == 201, outside_r.text
    assert outside_r.json()["final_amount_inr"] == 250
    assert outside_r.json()["status"] == "under_review"

    # Staff filter by participant_type, search by scholar_number, and CSV export
    tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"})
    manit_list = tc.get("/api/v1/staff/registrations", params={"participant_type": "manit"}).json()
    assert len(manit_list) == 2
    assert all(r["participant_type"] == "manit" and r["is_manit_verified"] is True for r in manit_list)

    outside_list = tc.get("/api/v1/staff/registrations", params={"participant_type": "outside"}).json()
    assert len(outside_list) == 1
    assert outside_list[0]["email"] == "rohan@othercollege.edu"

    scholar_search = tc.get("/api/v1/staff/registrations", params={"search": "2411201023"}).json()
    assert len(scholar_search) == 1
    assert scholar_search[0]["full_name"] == "Priya Nair"

    csv_r = tc.get("/api/v1/staff/registrations/export")
    assert csv_r.status_code == 200
    assert "Type,Scholar No,MANIT Verified" in csv_r.text
    assert "231112001,Yes" in csv_r.text
    assert "rohan@othercollege.edu" in csv_r.text


def test_otp_lockout_and_cross_event_and_disabled_flag(env):
    tc, Session, sent_emails = env
    ev1 = _create_paid_manit_free_event(tc, free_for_manit=True, title="Event One")
    ev2 = _create_paid_manit_free_event(tc, free_for_manit=False, title="Paid For All")

    # Disabled event rejects MANIT free verification
    dis_r = tc.post(
        f"/api/v1/public/events/{ev2['id']}/manit/request-verification",
        json={"scholar_number": "231112055"},
    )
    assert dis_r.status_code == 400

    # Request OTP on ev1 and exhaust 5 attempts
    assert tc.post(
        f"/api/v1/public/events/{ev1['id']}/manit/request-verification",
        json={"scholar_number": "231112055"},
    ).status_code == 200
    otp_code, raw_token = _extract_otp_and_token(sent_emails[-1]["body_text"])
    wrong_otp = "111111" if otp_code != "111111" else "222222"

    for attempt in range(4):
        r = tc.post(
            f"/api/v1/public/events/{ev1['id']}/manit/verify-otp",
            json={"email": "231112055@stu.manit.ac.in", "otp": wrong_otp},
        )
        assert r.status_code == 400

    # 5th wrong guess locks out the OTP
    fifth = tc.post(
        f"/api/v1/public/events/{ev1['id']}/manit/verify-otp",
        json={"email": "231112055@stu.manit.ac.in", "otp": wrong_otp},
    )
    assert fifth.status_code == 429

    # Correct OTP is now blocked due to lockout
    locked = tc.post(
        f"/api/v1/public/events/{ev1['id']}/manit/verify-otp",
        json={"email": "231112055@stu.manit.ac.in", "otp": otp_code},
    )
    assert locked.status_code == 429

    # Link token from ev1 cannot be used on ev2
    cross = tc.post(f"/api/v1/public/events/{ev2['id']}/manit/verify-link", json={"token": raw_token})
    assert cross.status_code == 400

    # Expired challenge cannot verify via link
    with Session() as db:
        ch = db.scalar(select(ManitEmailVerification).where(ManitEmailVerification.scholar_number == "231112055"))
        ch.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()

    exp_r = tc.post(f"/api/v1/public/events/{ev1['id']}/manit/verify-link", json={"token": raw_token})
    assert exp_r.status_code == 400


def test_mailer_html_highlights_otp_and_cta_button():
    html_out = render_html_email(
        "Verify MANIT Email",
        "Hi Student,\n\nScholar Number: 231112001\nVerification Code: 482913\n\nhttps://visioncse.in/events/abc/register/manit?token=xyz",
        action_url="https://visioncse.in/events/abc/register/manit?token=xyz",
        action_label="Verify MANIT Email & Continue",
    )
    assert "482913" in html_out
    assert "231112001" in html_out
    assert "Verify MANIT Email &amp; Continue" in html_out
    assert 'href="https://visioncse.in/events/abc/register/manit?token=xyz"' in html_out


def test_ensure_schema_migrations_upgrades_legacy_sqlite():
    eng = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool, future=True)
    with eng.begin() as conn:
        conn.execute(text("CREATE TABLE events (id VARCHAR(36) PRIMARY KEY, title VARCHAR(200))"))
        conn.execute(text("CREATE TABLE registrations (id VARCHAR(36) PRIMARY KEY, email VARCHAR(255))"))
        conn.execute(text("INSERT INTO events (id, title) VALUES ('e1', 'Old Event')"))
        conn.execute(text("INSERT INTO registrations (id, email) VALUES ('r1', 'old@example.com')"))

    ensure_schema_migrations(eng)
    ensure_schema_migrations(eng)  # idempotent second call

    insp = inspect(eng)
    ev_cols = {c["name"] for c in insp.get_columns("events")}
    reg_cols = {c["name"] for c in insp.get_columns("registrations")}
    assert "free_for_manit" in ev_cols
    assert {"participant_type", "scholar_number", "is_manit_verified", "email_verified_at"}.issubset(reg_cols)

    with eng.connect() as conn:
        assert conn.execute(text("SELECT free_for_manit FROM events WHERE id='e1'")).scalar() == 1
        assert conn.execute(text("SELECT participant_type FROM registrations WHERE id='r1'")).scalar() == "outside"


def test_outside_only_team_pricing_and_full_member_details(env):
    tc, _Session, sent_emails = env
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"1" * 40

    # Admin creates paid event: Single ₹399, Outside Team of 3 ₹1099, MANIT Free (individual only)
    tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"})
    res = tc.post(
        "/api/v1/admin/events",
        json={
            "title": "CodeSprint 2027",
            "is_paid": True,
            "fee_inr": 399,
            "team_registration_enabled": True,
            "team_fee_inr": 1099,
            "free_for_manit": True,
            "registration_mode": "team",
            "max_team_size": 3,
            "upi_id": "visioncse@sbi",
            "status": "open",
            "is_active": True,
            "is_published": True,
        },
    )
    assert res.status_code == 201, res.text
    ev = res.json()
    assert ev["fee_inr"] == 399
    assert ev["team_registration_enabled"] is True
    assert ev["team_fee_inr"] == 1099
    assert ev["max_team_size"] == 3

    # Create 10% coupon (with QR image) to verify single vs team fee calculation
    assert tc.post(
        "/api/v1/admin/coupons/with-qr",
        data={
            "event_id": ev["id"],
            "code": "SAVE10",
            "discount_type": "percentage",
            "discount_value": 10,
            "max_discount_inr": 500,
            "usage_limit": 20,
        },
        files={"qr_file": ("save10_qr.png", png_bytes, "image/png")},
    ).status_code == 201
    tc.post("/api/v1/admin/auth/logout")

    # Public card exposes exact single + team pricing
    pub = tc.get("/api/v1/public/events").json()["upcoming"][0]
    assert pub["fee_inr"] == 399
    assert pub["team_registration_enabled"] is True
    assert pub["team_fee_inr"] == 1099
    assert pub["max_team_size"] == 3

    # Coupon validates against single fee (₹399) vs team fee (₹1099)
    cp_single = tc.post("/api/v1/public/coupons/validate", json={"event_id": ev["id"], "code": "SAVE10", "registration_type": "individual"}).json()
    assert cp_single["base_amount_inr"] == 399 and cp_single["discount_amount_inr"] == 40 and cp_single["final_amount_inr"] == 359
    cp_team = tc.post("/api/v1/public/coupons/validate", json={"event_id": ev["id"], "code": "SAVE10", "registration_type": "team"}).json()
    assert cp_team["base_amount_inr"] == 1099 and cp_team["discount_amount_inr"] == 110 and cp_team["final_amount_inr"] == 989

    # Individual registration charges ₹399 and rejects extra teammates
    ind_bad = tc.post(
        f"/api/v1/public/events/{ev['id']}/register",
        data={
            "registration_type": "individual",
            "full_name": "Solo Bad",
            "email": "solobad@other.edu",
            "phone": "9876543210",
            "team_members_json": json.dumps([{"name": "M2", "email": "m2@other.edu", "phone": "9876543211"}]),
        },
        files={"screenshot": ("p.png", png_bytes, "image/png")},
    )
    assert ind_bad.status_code == 400

    ind_ok = tc.post(
        f"/api/v1/public/events/{ev['id']}/register",
        data={
            "registration_type": "individual",
            "full_name": "Solo Student",
            "email": "solo@other.edu",
            "phone": "9876543210",
        },
        files={"screenshot": ("p.png", png_bytes, "image/png")},
    )
    assert ind_ok.status_code == 201, ind_ok.text
    assert ind_ok.json()["final_amount_inr"] == 399

    # Team of 3 rejects missing member (only 1 extra member instead of 2)
    missing_member = tc.post(
        f"/api/v1/public/events/{ev['id']}/register",
        data={
            "registration_type": "team",
            "full_name": "Leader One",
            "email": "leader@other.edu",
            "phone": "9876543210",
            "team_name": "Incomplete Trio",
            "team_members_json": json.dumps([
                {"name": "Member Two", "email": "m2@other.edu", "phone": "9876543211"},
            ]),
        },
        files={"screenshot": ("p.png", png_bytes, "image/png")},
    )
    assert missing_member.status_code == 400
    assert "all 3 members" in missing_member.json()["detail"]

    # Team of 3 rejects missing phone on member 3
    missing_phone = tc.post(
        f"/api/v1/public/events/{ev['id']}/register",
        data={
            "registration_type": "team",
            "full_name": "Leader One",
            "email": "leader@other.edu",
            "phone": "9876543210",
            "team_name": "Bad Phone Trio",
            "team_members_json": json.dumps([
                {"name": "Member Two", "email": "m2@other.edu", "phone": "9876543211"},
                {"name": "Member Three", "email": "m3@other.edu", "phone": ""},
            ]),
        },
        files={"screenshot": ("p.png", png_bytes, "image/png")},
    )
    assert missing_phone.status_code == 400

    # Complete Team of 3 registration with all details + SAVE10 coupon -> ₹989
    team_ok = tc.post(
        f"/api/v1/public/events/{ev['id']}/register",
        data={
            "registration_type": "team",
            "full_name": "Leader One",
            "email": "leader@other.edu",
            "phone": "9876543210",
            "team_name": "Alpha Trio",
            "coupon_code": "SAVE10",
            "team_members_json": json.dumps([
                {"name": "Member Two", "email": "m2@other.edu", "phone": "9876543211"},
                {"name": "Member Three", "email": "m3@other.edu", "phone": "9876543212"},
            ]),
        },
        files={"screenshot": ("p.png", png_bytes, "image/png")},
    )
    assert team_ok.status_code == 201, team_ok.text
    assert team_ok.json()["final_amount_inr"] == 989

    # CSV includes team members with phone numbers
    tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"})
    csv_text = tc.get("/api/v1/staff/registrations/export").text
    assert "Team Members" in csv_text
    assert "Member Two <m2@other.edu> (9876543211)" in csv_text
    assert "Member Three <m3@other.edu> (9876543212)" in csv_text
    tc.post("/api/v1/admin/auth/logout")

    # MANIT student flow strictly rejects team registration (outside-only!)
    assert tc.post(
        f"/api/v1/public/events/{ev['id']}/manit/request-verification",
        json={"scholar_number": "231112077"},
    ).status_code == 200
    _, raw_link = _extract_otp_and_token(sent_emails[-1]["body_text"])
    proof = tc.post(f"/api/v1/public/events/{ev['id']}/manit/verify-link", json={"token": raw_link}).json()["verification_token"]

    manit_team = tc.post(
        f"/api/v1/public/events/{ev['id']}/manit/register",
        json={
            "verification_token": proof,
            "full_name": "MANIT Leader",
            "phone": "9876543210",
            "team_name": "MANIT Squad",
            "team_members": [
                {"name": "M2", "email": "m2@stu.manit.ac.in", "phone": "9876543211"},
            ],
        },
    )
    assert manit_team.status_code == 400
    assert "outside college students only" in manit_team.json()["detail"].lower()

