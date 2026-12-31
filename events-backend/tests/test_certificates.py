import io
import zipfile
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import _failed_attempts, hash_password
from app.main import app
from app.models.auth import StaffUser, User
from app.models.registration import Registration
from app.modules.certificates import router as cert_router
from app.services.event_lifecycle import today_ist


@pytest.fixture()
def client(tmp_path, monkeypatch):
    _failed_attempts.clear()
    tpl_dir = tmp_path / "templates"
    pdf_dir = tmp_path / "issued"
    tpl_dir.mkdir()
    pdf_dir.mkdir()
    monkeypatch.setattr(cert_router, "TEMPLATE_DIR", tpl_dir)
    monkeypatch.setattr(cert_router, "PDF_DIR", pdf_dir)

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


def _make_sample_png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (1200, 850), (240, 245, 255)).save(buf, format="PNG")
    return buf.getvalue()


def _make_sample_pdf() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (1200, 850), (255, 250, 240)).save(buf, format="PDF", resolution=150.0)
    return buf.getvalue()


def test_admin_only_certificates_png_pdf_and_attendance_eligibility(client):
    tc, Session = client

    # Admin creates free event
    tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"})
    ev = tc.post("/api/v1/admin/events", json={"title": "Canva Cert Event", "event_date": today_ist().isoformat(), "is_paid": False, "is_active": True, "status": "open"}).json()
    ev_id = ev["id"]

    # Register 2 participants; mark ONLY Ananya present
    tc.post(f"/api/v1/public/events/{ev_id}/register", data={"full_name": "Ananya Gupta", "email": "ananya@manit.edu", "phone": "9876543210"})
    tc.post(f"/api/v1/public/events/{ev_id}/register", data={"full_name": "RohanAbsent", "email": "rohan@manit.edu", "phone": "9876543211"})

    with Session() as db:
        u1 = db.scalar(select(User).where(User.email == "ananya@manit.edu"))
        u2 = db.scalar(select(User).where(User.email == "rohan@manit.edu"))
        u1.password_hash = hash_password("Pass@12345")
        u2.password_hash = hash_password("Pass@12345")
        ananya_reg = db.scalar(select(Registration).where(Registration.email == "ananya@manit.edu"))
        ananya_qr = ananya_reg.qr_token
        db.commit()

    assert tc.post("/api/v1/staff/attendance/scan", json={"qr_token": ananya_qr, "event_id": ev_id}).status_code == 201
    tc.post("/api/v1/admin/auth/logout")

    # Moderator MUST be blocked from ALL admin certificate endpoints
    tc.post("/api/v1/moderator/auth/login", json={"email": "mod1@visioncse.in", "password": "ModOne@2026"})
    assert tc.get(f"/api/v1/admin/certificates?event_id={ev_id}").status_code == 401
    assert tc.post("/api/v1/admin/certificates/template", data={"event_id": ev_id}, files={"file": ("c.png", _make_sample_png(), "image/png")}).status_code == 401
    assert tc.post("/api/v1/admin/certificates/generate", json={"event_id": ev_id}).status_code == 401
    tc.post("/api/v1/moderator/auth/logout")

    # Admin uploads PNG template first
    tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"})
    up_png = tc.post("/api/v1/admin/certificates/template", data={"event_id": ev_id}, files={"file": ("canva.png", _make_sample_png(), "image/png")})
    assert up_png.status_code == 200 and up_png.json()["image_width"] == 1200

    # Admin replaces template with a REAL PDF template (verifies pypdfium2 conversion!)
    up_pdf = tc.post("/api/v1/admin/certificates/template", data={"event_id": ev_id}, files={"file": ("canva_design.pdf", _make_sample_pdf(), "application/pdf")})
    assert up_pdf.status_code == 200, up_pdf.text
    assert up_pdf.json()["original_filename"] == "canva_design.pdf"
    assert tc.get(f"/api/v1/admin/certificates/template/{ev_id}/preview").status_code == 200

    # Save name-only layout
    lay = tc.put(f"/api/v1/admin/certificates/template/{ev_id}/layout", json={
        "x_pct": 50.0,
        "y_pct": 48.0,
        "font_size_pct": 4.8,
        "font_color": "#1e3a8a",
        "font_style": "serif",
        "align": "center",
        "max_width_pct": 75.0,
    })
    assert lay.status_code == 200

    # Generate -> ONLY Ananya (attended at least once) gets a cert!
    gen1 = tc.post("/api/v1/admin/certificates/generate", json={"event_id": ev_id})
    assert gen1.status_code == 200, gen1.text
    assert gen1.json()["total_eligible"] == 1
    assert gen1.json()["generated_count"] == 1

    # Duplicate-safe second run skips already issued
    gen2 = tc.post("/api/v1/admin/certificates/generate", json={"event_id": ev_id})
    assert gen2.status_code == 200
    assert gen2.json()["generated_count"] == 0 and gen2.json()["skipped_count"] == 1

    overview = tc.get(f"/api/v1/admin/certificates?event_id={ev_id}").json()
    cert_id = overview["certificates"][0]["id"]
    assert overview["certificates"][0]["participant_name"] == "Ananya Gupta"

    # Admin PDF download & ZIP export
    pdf_res = tc.get(f"/api/v1/admin/certificates/{cert_id}/download")
    assert pdf_res.status_code == 200 and pdf_res.content.startswith(b"%PDF")

    zip_res = tc.get(f"/api/v1/admin/certificates/export-zip?event_id={ev_id}")
    assert zip_res.status_code == 200
    with zipfile.ZipFile(io.BytesIO(zip_res.content)) as zf:
        assert "Ananya_Gupta.pdf" in zf.namelist()
    tc.post("/api/v1/admin/auth/logout")

    # User ownership: Ananya can download hers; Rohan CANNOT
    tc.post("/api/v1/user/auth/login", json={"email": "ananya@manit.edu", "password": "Pass@12345"})
    my_certs = tc.get("/api/v1/user/certificates").json()
    assert len(my_certs) == 1
    assert tc.get(f"/api/v1/user/certificates/{cert_id}/download").content.startswith(b"%PDF")
    tc.post("/api/v1/user/auth/logout")

    tc.post("/api/v1/user/auth/login", json={"email": "rohan@manit.edu", "password": "Pass@12345"})
    assert tc.get("/api/v1/user/certificates").json() == []
    assert tc.get(f"/api/v1/user/certificates/{cert_id}/download").status_code == 404
