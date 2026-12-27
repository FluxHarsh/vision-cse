import json
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import _failed_attempts, hash_password
from app.main import app
from app.models.auth import StaffUser, User
from app.models.registration import EmailLog
from app.modules.registrations import router as reg_router
from app.modules.payments import router as pay_router


@pytest.fixture()
def client(tmp_path, monkeypatch):
    _failed_attempts.clear()
    monkeypatch.setattr(reg_router, "PRIVATE_PAYMENTS_DIR", tmp_path)
    monkeypatch.setattr(pay_router, "PRIVATE_PAYMENTS_DIR", tmp_path)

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


def test_coupons_registration_reject_resubmit_and_approve_flow(client):
    tc, Session = client
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"1" * 40

    # Admin creates paid event + coupon
    tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"})
    ev = tc.post("/api/v1/admin/events", json={
        "title": "Vision AI Bootcamp",
        "is_paid": True,
        "fee_inr": 300,
        "max_capacity": 2,
        "upi_id": "visioncse@sbi",
        "custom_fields": [{"key": "scholar_no", "label": "Scholar No", "type": "text", "required": True}],
        "status": "open",
        "is_active": True,
        "is_published": True,
    }).json()

    cp = tc.post(
        "/api/v1/admin/coupons/with-qr",
        data={
            "event_id": ev["id"],
            "code": "EARLYBIRD",
            "discount_type": "percentage",
            "discount_value": 30,
            "max_discount_inr": 100,
            "usage_limit": 1,
        },
        files={"qr_file": ("earlybird_qr.png", png_bytes, "image/png")},
    )
    assert cp.status_code == 201
    tc.post("/api/v1/admin/auth/logout")

    # Moderator CANNOT manage coupons
    tc.post("/api/v1/moderator/auth/login", json={"email": "mod1@visioncse.in", "password": "ModOne@2026"})
    assert tc.get("/api/v1/admin/coupons").status_code == 401
    assert tc.post("/api/v1/admin/coupons", json={"event_id": ev["id"], "code": "HACK", "discount_type": "fixed", "discount_value": 50}).status_code == 401
    tc.post("/api/v1/moderator/auth/logout")

    # Public coupon validation works
    val = tc.post("/api/v1/public/coupons/validate", json={"event_id": ev["id"], "code": "earlybird"})
    assert val.status_code == 200
    assert val.json()["valid"] is True
    assert val.json()["discount_amount_inr"] == 90
    assert val.json()["final_amount_inr"] == 210

    # Paid registration WITHOUT screenshot fails
    assert tc.post(f"/api/v1/public/events/{ev['id']}/register", data={
        "full_name": "Kabir Patel",
        "email": "kabir@manit.edu",
        "custom_answers_json": json.dumps({"scholar_no": "231112001"}),
    }).status_code == 400

    # Paid registration WITH screenshot + coupon succeeds (usage_limit=1 consumed)
    reg_res = tc.post(
        f"/api/v1/public/events/{ev['id']}/register",
        data={
            "full_name": "Kabir Patel",
            "email": "kabir@manit.edu",
            "phone": "9876543210",
            "custom_answers_json": json.dumps({"scholar_no": "231112001"}),
            "coupon_code": "EARLYBIRD",
        },
        files={"screenshot": ("pay.png", png_bytes, "image/png")},
    )
    assert reg_res.status_code == 201, reg_res.text
    reg_code = reg_res.json()["registration_code"]
    assert reg_res.json()["final_amount_inr"] == 210
    assert reg_res.json()["status"] == "under_review"

    # Coupon usage limit now exhausted
    assert tc.post("/api/v1/public/coupons/validate", json={"event_id": ev["id"], "code": "EARLYBIRD"}).json()["valid"] is False

    # Unauthenticated users CANNOT view private payment screenshots
    assert tc.get("/api/v1/staff/payments").status_code == 401

    # Moderator CAN view queue, view private screenshot, and REJECT with reason
    tc.post("/api/v1/moderator/auth/login", json={"email": "mod1@visioncse.in", "password": "ModOne@2026"})
    pay_summary = tc.get("/api/v1/staff/payments").json()
    assert pay_summary["pending_count"] == 1
    pay_id = pay_summary["payments"][0]["id"]
    assert tc.get(f"/api/v1/staff/payments/{pay_id}/screenshot").status_code == 200
    assert tc.post(f"/api/v1/staff/payments/{pay_id}/reject", json={"reason": "Blurry screenshot"}).status_code == 200
    tc.post("/api/v1/moderator/auth/logout")

    # Public status lookup shows rejected + reason; user resubmits clearer screenshot
    st = tc.get("/api/v1/public/registrations/status", params={"code": reg_code, "email": "kabir@manit.edu"})
    assert st.status_code == 200
    assert st.json()["status"] == "rejected"
    assert st.json()["latest_rejection_reason"] == "Blurry screenshot"

    resub = tc.post(
        "/api/v1/public/registrations/resubmit",
        data={"code": reg_code, "email": "kabir@manit.edu"},
        files={"screenshot": ("pay_v2.png", png_bytes, "image/png")},
    )
    assert resub.status_code == 200
    assert resub.json()["attempt_number"] == 2

    # Admin approves attempt #2 -> creates User account with Argon2id hash & sends email log
    tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"})
    pay2 = [p for p in tc.get("/api/v1/staff/payments").json()["payments"] if p["attempt_number"] == 2][0]
    app_res = tc.post(f"/api/v1/staff/payments/{pay2['id']}/approve")
    assert app_res.status_code == 200
    assert tc.get("/api/v1/staff/payments").json()["verified_collections_inr"] == 210

    with Session() as db:
        u = db.scalar(select(User).where(User.email == "kabir@manit.edu"))
        assert u is not None and u.password_hash.startswith("$argon2id$") and u.must_change_password is True
        logs = db.scalars(select(EmailLog).where(EmailLog.email_type == "payment_approved_password")).all()
        assert len(logs) == 1
        assert "Vc@" not in logs[0].subject

    # CSV exports work
    assert tc.get("/api/v1/staff/registrations/export").status_code == 200
    assert tc.get("/api/v1/staff/payments/export").status_code == 200
