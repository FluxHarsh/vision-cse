import json
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
import pytest

from app.core.database import Base, get_db
from app.core.security import _failed_attempts, hash_password
from app.main import app
from app.models.auth import StaffUser
from app.modules.events import router as events_router
from app.modules.registrations import router as reg_router
from app.modules.payments import router as pay_router


@pytest.fixture()
def client(tmp_path, monkeypatch):
    _failed_attempts.clear()
    monkeypatch.setattr(events_router, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(reg_router, "PRIVATE_PAYMENTS_DIR", tmp_path)
    monkeypatch.setattr(pay_router, "PRIVATE_PAYMENTS_DIR", tmp_path)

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
        yield tc
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=eng)
    eng.dispose()


def test_multi_tier_qr_coupon_qr_swap_and_member_validation(client: TestClient):
    tc = client
    png1 = b"\x89PNG\r\n\x1a\n" + b"1" * 32
    png3 = b"\x89PNG\r\n\x1a\n" + b"3" * 32
    png5 = b"\x89PNG\r\n\x1a\n" + b"5" * 32
    png_cp3 = b"\x89PNG\r\n\x1a\n" + b"C" * 32

    assert tc.post("/api/v1/admin/auth/login", json={"email": "admin@test.in", "password": "AdminPass@1"}).status_code == 200

    # Create event with 3 tiers: Individual (₹399), Team of 3 (₹1099), Team of 5 (₹1699)
    ev = tc.post("/api/v1/admin/events", json={
        "title": "WebVision 2027",
        "is_paid": True,
        "upi_id": "vision@upi",
        "registration_tiers": [
            {"label": "Individual", "team_size": 1, "fee_inr": 399},
            {"label": "Team of 3", "team_size": 3, "fee_inr": 1099},
            {"label": "Team of 5", "team_size": 5, "fee_inr": 1699},
        ],
        "status": "open",
        "is_active": True,
        "is_published": True,
    }).json()
    assert len(ev["registration_tiers"]) == 3

    # Upload a distinct QR code for each tier
    for key, payload in [("size_1", png1), ("size_3", png3), ("size_5", png5)]:
        up = tc.post(f"/api/v1/admin/events/{ev['id']}/tiers/{key}/upi-qr", files={"file": (f"{key}.png", payload, "image/png")})
        assert up.status_code == 200, up.text
    ev_loaded = tc.get(f"/api/v1/public/events/{ev['id']}").json()
    qr_map = {t["key"]: t["qr_url"] for t in ev_loaded["registration_tiers"]}
    assert qr_map["size_1"] != qr_map["size_3"] != qr_map["size_5"]

    # Coupon creation without QR MUST fail (400)
    no_qr = tc.post("/api/v1/admin/coupons", json={
        "event_id": ev["id"], "code": "NOQR", "discount_type": "fixed", "discount_value": 100, "tier_key": "size_3",
    })
    assert no_qr.status_code == 400

    # Create coupon scoped to Team of 3 with its own discounted QR
    cp_res = tc.post(
        "/api/v1/admin/coupons/with-qr",
        data={
            "event_id": ev["id"],
            "code": "TEAM200",
            "discount_type": "fixed",
            "discount_value": 200,
            "tier_key": "size_3",
            "usage_limit": 10,
        },
        files={"qr_file": ("team200.png", png_cp3, "image/png")},
    )
    assert cp_res.status_code == 201, cp_res.text

    # Coupon rejected on Individual, accepted on Team of 3 with DIFFERENT qr_url!
    val_ind = tc.post("/api/v1/public/coupons/validate", json={"event_id": ev["id"], "code": "TEAM200", "tier_key": "size_1"}).json()
    assert val_ind["valid"] is False

    val_t3 = tc.post("/api/v1/public/coupons/validate", json={"event_id": ev["id"], "code": "TEAM200", "tier_key": "size_3"}).json()
    assert val_t3["valid"] is True
    assert val_t3["base_amount_inr"] == 1099
    assert val_t3["final_amount_inr"] == 899
    assert val_t3["qr_url"] is not None
    assert val_t3["qr_url"] != qr_map["size_3"]

    # Team of 5 with only 2 extra members MUST fail (400)
    bad_t5 = tc.post(
        f"/api/v1/public/events/{ev['id']}/register",
        data={
            "registration_type": "team",
            "tier_key": "size_5",
            "full_name": "Leader Five",
            "email": "lead5@college.edu",
            "phone": "9999999991",
            "team_name": "Squad Five",
            "team_members_json": json.dumps([
                {"name": "M2", "email": "m2@college.edu", "phone": "9999999992"},
                {"name": "M3", "email": "m3@college.edu", "phone": "9999999993"},
            ]),
        },
        files={"screenshot": ("pay.png", png5, "image/png")},
    )
    assert bad_t5.status_code == 400

    # Team of 3 WITH coupon TEAM200 + exact 2 teammates succeeds (201) & status returns coupon QR
    ok_t3 = tc.post(
        f"/api/v1/public/events/{ev['id']}/register",
        data={
            "registration_type": "team",
            "tier_key": "size_3",
            "full_name": "Leader Three",
            "email": "lead3@college.edu",
            "phone": "9999999981",
            "team_name": "Trio",
            "team_members_json": json.dumps([
                {"name": "M2", "email": "t3m2@college.edu", "phone": "9999999982"},
                {"name": "M3", "email": "t3m3@college.edu", "phone": "9999999983"},
            ]),
            "coupon_code": "TEAM200",
        },
        files={"screenshot": ("pay.png", png_cp3, "image/png")},
    )
    assert ok_t3.status_code == 201, ok_t3.text
    assert ok_t3.json()["final_amount_inr"] == 899
    code = ok_t3.json()["registration_code"]

    status_resp = tc.get("/api/v1/public/registrations/status", params={"code": code, "email": "lead3@college.edu"}).json()
    assert status_resp["upi_qr_url"] == val_t3["qr_url"]
