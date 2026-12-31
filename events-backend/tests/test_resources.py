import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import _failed_attempts, hash_password
from app.main import app
from app.models.auth import StaffUser, User
from app.modules.resources import router as res_router


@pytest.fixture()
def client(tmp_path, monkeypatch):
    _failed_attempts.clear()
    monkeypatch.setattr(res_router, "RESOURCE_DIR", tmp_path)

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


def test_event_resources_file_link_gating_and_window(client):
    tc, Session = client

    tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"})
    ev = tc.post("/api/v1/admin/events", json={"title": "Resource Event", "is_paid": False, "is_active": True, "status": "open"}).json()
    ev_id = ev["id"]
    tc.post("/api/v1/admin/auth/logout")

    # Confirmed participant registers
    tc.post(f"/api/v1/public/events/{ev_id}/register", data={"full_name": "Ananya", "email": "ananya@manit.edu", "phone": "9876543210"})
    with Session() as db:
        u = db.scalar(select(User).where(User.email == "ananya@manit.edu"))
        u.password_hash = hash_password("Pass@12345")
        db.commit()

    # Moderator uploads a CONFIRMED-ONLY PDF + a PUBLIC file + an external link + blocks javascript: URL & .exe
    tc.post("/api/v1/moderator/auth/login", json={"email": "mod1@visioncse.in", "password": "ModOne@2026"})
    assert tc.post("/api/v1/staff/resources/link", json={"event_id": ev_id, "title": "Bad", "external_url": "javascript:alert(1)"}).status_code == 400
    assert tc.post("/api/v1/staff/resources/upload", data={"event_id": ev_id, "title": "Evil"}, files={"file": ("run.exe", b"mz", "application/octet-stream")}).status_code == 400

    priv = tc.post(
        "/api/v1/staff/resources/upload",
        data={"event_id": ev_id, "title": "Secret Slides", "category": "PPT / Slides", "confirmed_only": "true"},
        files={"file": ("slides.pdf", b"%PDF-1.4 demo", "application/pdf")},
    )
    assert priv.status_code == 201
    priv_id = priv.json()["id"]

    pub = tc.post(
        "/api/v1/staff/resources/upload",
        data={"event_id": ev_id, "title": "Setup Checklist", "category": "Documents", "confirmed_only": "false"},
        files={"file": ("setup.txt", b"Install Python", "text/plain")},
    )
    assert pub.status_code == 201
    pub_id = pub.json()["id"]

    future = tc.post(
        "/api/v1/staff/resources/link",
        json={"event_id": ev_id, "title": "Future Repo", "external_url": "https://github.com/FluxHarsh/vision-cse", "confirmed_only": True, "available_from": "2099-01-01"},
    )
    assert future.status_code == 201
    tc.post("/api/v1/moderator/auth/logout")

    # Public sees ONLY non-confirmed-only available resource
    pub_list = tc.get(f"/api/v1/public/events/{ev_id}/resources").json()
    assert [x["id"] for x in pub_list] == [pub_id]
    assert tc.get(f"/api/v1/public/resources/{pub_id}/download").status_code == 200
    assert tc.get(f"/api/v1/public/resources/{priv_id}/download").status_code == 403

    # Confirmed participant can download private slides, sees future link as inaccessible
    tc.post("/api/v1/user/auth/login", json={"email": "ananya@manit.edu", "password": "Pass@12345"})
    user_list = tc.get("/api/v1/user/resources").json()
    by_id = {x["id"]: x for x in user_list}
    assert by_id[priv_id]["accessible"] is True
    assert by_id[future.json()["id"]]["accessible"] is False
    assert tc.get(f"/api/v1/user/resources/{priv_id}/download").content.startswith(b"%PDF")
