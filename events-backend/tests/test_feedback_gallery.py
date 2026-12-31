import io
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
from app.modules.gallery import router as gallery_router


@pytest.fixture()
def client(tmp_path, monkeypatch):
    _failed_attempts.clear()
    monkeypatch.setattr(gallery_router, "GALLERY_DIR", tmp_path)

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


def _png() -> bytes:
    b = io.BytesIO()
    Image.new("RGB", (600, 400), (30, 64, 175)).save(b, format="PNG")
    return b.getvalue()


def test_feedback_anonymous_duplicate_block_and_analytics(client):
    tc, Session = client

    tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"})
    ev = tc.post("/api/v1/admin/events", json={"title": "Feedback Event", "is_paid": False, "is_active": True, "status": "open", "feedback_enabled": True}).json()
    ev_id = ev["id"]
    tc.post("/api/v1/admin/auth/logout")

    tc.post(f"/api/v1/public/events/{ev_id}/register", data={"full_name": "Ananya", "email": "ananya@manit.edu", "phone": "9876543210"})
    tc.post(f"/api/v1/public/events/{ev_id}/register", data={"full_name": "Kabir", "email": "kabir@manit.edu", "phone": "9876543211"})

    with Session() as db:
        for em in ("ananya@manit.edu", "kabir@manit.edu"):
            u = db.scalar(select(User).where(User.email == em))
            u.password_hash = hash_password("Pass@12345")
        r1_id = db.scalar(select(Registration).where(Registration.email == "ananya@manit.edu")).id
        r2_id = db.scalar(select(Registration).where(Registration.email == "kabir@manit.edu")).id
        db.commit()

    # Ananya submits ANONYMOUS feedback; duplicate MUST fail with 409
    tc.post("/api/v1/user/auth/login", json={"email": "ananya@manit.edu", "password": "Pass@12345"})
    elig = tc.get("/api/v1/user/feedback/eligibility").json()
    assert elig[0]["can_submit"] is True
    fb1 = tc.post("/api/v1/user/feedback", json={
        "registration_id": r1_id,
        "is_anonymous": True,
        "overall_rating": 5,
        "speaker_rating": 4,
        "content_rating": 5,
        "organization_rating": 4,
        "comments": "Awesome session!",
    })
    assert fb1.status_code == 201
    assert tc.post("/api/v1/user/feedback", json={
        "registration_id": r1_id,
        "is_anonymous": True,
        "overall_rating": 4,
        "speaker_rating": 4,
        "content_rating": 4,
        "organization_rating": 4,
    }).status_code == 409
    tc.post("/api/v1/user/auth/logout")

    # Kabir submits named feedback
    tc.post("/api/v1/user/auth/login", json={"email": "kabir@manit.edu", "password": "Pass@12345"})
    assert tc.post("/api/v1/user/feedback", json={
        "registration_id": r2_id,
        "is_anonymous": False,
        "overall_rating": 3,
        "speaker_rating": 4,
        "content_rating": 3,
        "organization_rating": 4,
        "comments": "More Q&A time please.",
    }).status_code == 201
    tc.post("/api/v1/user/auth/logout")

    # Moderator sees analytics (anonymous name strictly None), blocked from CSV export (Admin-only)
    tc.post("/api/v1/moderator/auth/login", json={"email": "mod1@visioncse.in", "password": "ModOne@2026"})
    stats = tc.get(f"/api/v1/staff/feedback?event_id={ev_id}").json()
    assert stats["total_responses"] == 2
    assert stats["avg_overall"] == 4.0
    anon_item = [x for x in stats["responses"] if x["is_anonymous"]][0]
    assert anon_item["participant_name"] is None
    assert tc.get(f"/api/v1/staff/feedback/export?event_id={ev_id}").status_code == 401
    tc.post("/api/v1/moderator/auth/logout")

    # Admin CAN export CSV
    tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"})
    exp = tc.get(f"/api/v1/staff/feedback/export?event_id={ev_id}")
    assert exp.status_code == 200 and "Anonymous" in exp.text and "Kabir" in exp.text


def test_gallery_draft_hiding_publish_and_video_link(client):
    tc, _ = client

    tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"})
    ev = tc.post("/api/v1/admin/events", json={"title": "Gallery Event", "is_paid": False, "is_active": True, "status": "open"}).json()
    ev_id = ev["id"]

    # Upload draft photo -> hidden from public list & direct media URL!
    up = tc.post(
        "/api/v1/staff/gallery/upload",
        data={"event_id": ev_id, "album": "Day 1", "caption": "Opening Keynote", "is_published": "false"},
        files={"file": ("keynote.png", _png(), "image/png")},
    )
    assert up.status_code == 201
    item_id = up.json()["id"]
    stored_name = up.json()["media_url"].split("/")[-1]
    assert tc.get("/api/v1/public/gallery").json() == []
    assert tc.get(f"/api/v1/public/gallery/media/{stored_name}").status_code == 404
    # Staff CAN still preview draft
    assert tc.get(f"/api/v1/staff/gallery/media/{stored_name}").status_code == 200

    # Publish photo -> visible publicly
    pub = tc.patch(f"/api/v1/staff/gallery/{item_id}", json={"is_published": True})
    assert pub.status_code == 200 and pub.json()["is_published"] is True
    assert len(tc.get("/api/v1/public/gallery").json()) == 1
    assert tc.get(f"/api/v1/public/gallery/media/{stored_name}").status_code == 200

    # Video link validation
    assert tc.post("/api/v1/staff/gallery/link", json={"event_id": ev_id, "external_url": "javascript:alert(1)"}).status_code == 400
    vid = tc.post("/api/v1/staff/gallery/link", json={"event_id": ev_id, "album": "Highlights", "external_url": "https://youtube.com/watch?v=demo", "caption": "Recap Video", "is_published": True})
    assert vid.status_code == 201
    assert len(tc.get("/api/v1/public/gallery").json()) == 2


def test_gallery_batch_upload_optional_caption_and_google_drive(client):
    tc, _ = client
    tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"})
    ev = tc.post("/api/v1/admin/events", json={"title": "Drive Gallery Event", "is_paid": False, "is_active": True, "status": "open"}).json()
    ev_id = ev["id"]

    # Batch upload 2 photos with blank caption (optional)
    batch = tc.post(
        "/api/v1/staff/gallery/upload-batch",
        data={"event_id": ev_id, "album": "Day 1", "caption": "", "is_published": "true"},
        files=[
            ("files", ("p1.png", _png(), "image/png")),
            ("files", ("p2.png", _png(), "image/png")),
        ],
    )
    assert batch.status_code == 201, batch.text
    assert len(batch.json()) == 2
    assert all(item["caption"] == "" and item["media_type"] == "photo" for item in batch.json())

    # Google Drive single photo link -> normalized to thumbnail photo URL
    d_photo = tc.post(
        "/api/v1/staff/gallery/link",
        json={
            "event_id": ev_id,
            "album": "Drive Photos",
            "external_url": "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view?usp=sharing",
            "caption": "",
            "is_published": True,
        },
    )
    assert d_photo.status_code == 201, d_photo.text
    assert d_photo.json()["media_type"] == "photo"
    assert "drive.google.com/thumbnail?id=1AbCdEfGhIjKlMnOpQr" in d_photo.json()["external_url"]

    spoofed_drive = tc.post(
        "/api/v1/staff/gallery/link",
        json={
            "event_id": ev_id,
            "album": "External Link",
            "external_url": "https://drive.google.com.evil.example/file/d/1AbCdEfGhIjKlMnOpQr/view",
        },
    )
    assert spoofed_drive.status_code == 201
    assert spoofed_drive.json()["media_type"] == "video_link"
    assert spoofed_drive.json()["external_url"].startswith("https://drive.google.com.evil.example/")

    # Google Drive folder link -> preserved as video_link album URL
    d_folder = tc.post(
        "/api/v1/staff/gallery/link",
        json={
            "event_id": ev_id,
            "album": "Full Album",
            "external_url": "https://drive.google.com/drive/folders/1ZyXwVuTsRqPoNmLkJi?usp=sharing",
            "caption": "",
            "is_published": True,
        },
    )
    assert d_folder.status_code == 201, d_folder.text
    assert d_folder.json()["media_type"] == "video_link"
    assert "/drive/folders/1ZyXwVuTsRqPoNmLkJi" in d_folder.json()["external_url"]

    assert len(tc.get(f"/api/v1/public/gallery?event_id={ev_id}").json()) == 4
