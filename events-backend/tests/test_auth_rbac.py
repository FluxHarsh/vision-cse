import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import _failed_attempts, hash_password
from app.main import app
from app.models.auth import StaffUser, User


@pytest.fixture()
def client():
    _failed_attempts.clear()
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
            StaffUser(full_name="Admin Two", email="admin2@visioncse.in", password_hash=hash_password("AdminTwo@2026"), role="admin"),
            StaffUser(full_name="Mod One", email="mod1@visioncse.in", password_hash=hash_password("ModOne@2026"), role="moderator"),
            StaffUser(full_name="Mod Two", email="mod2@visioncse.in", password_hash=hash_password("ModTwo@2026"), role="moderator"),
            User(full_name="Test User", email="user1@manit.edu", password_hash=hash_password("UserOne@2026"), must_change_password=True),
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


def test_health_and_empty_public_events(client):
    tc, _ = client
    assert tc.get("/api/v1/health").json()["status"] == "ok"
    ev = tc.get("/api/v1/public/events")
    assert ev.status_code == 200
    assert ev.json() == {"upcoming": [], "past": []}


def test_admin_login_cookies_rbac_and_isolation(client):
    tc, Session = client
    # Wrong password rejected
    assert tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "wrong"}).status_code == 401
    # Moderator cannot log in via Admin login endpoint
    assert tc.post("/api/v1/admin/auth/login", json={"email": "mod1@visioncse.in", "password": "ModOne@2026"}).status_code == 401

    res = tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"})
    assert res.status_code == 200
    assert res.json()["user"]["role"] == "admin"
    assert "vcse_admin_access" in tc.cookies
    assert "vcse_admin_refresh" in tc.cookies

    # Can access admin-only & staff, CANNOT access moderator-only or user-only
    assert tc.get("/api/v1/admin/auth/me").status_code == 200
    assert tc.get("/api/v1/rbac/admin-only").status_code == 200
    assert tc.get("/api/v1/rbac/staff").status_code == 200
    assert tc.get("/api/v1/rbac/moderator-only").status_code == 401
    assert tc.get("/api/v1/rbac/user-only").status_code == 401

    # Refresh rotates session row and revokes old one
    old_refresh = tc.cookies.get("vcse_admin_refresh")
    ref = tc.post("/api/v1/admin/auth/refresh")
    assert ref.status_code == 200
    new_refresh = tc.cookies.get("vcse_admin_refresh")
    assert new_refresh != old_refresh

    with Session() as db:
        count = db.execute(text("SELECT COUNT(*) FROM auth_sessions WHERE realm='admin'")).scalar()
        revoked = db.execute(text("SELECT COUNT(*) FROM auth_sessions WHERE realm='admin' AND revoked_at IS NOT NULL")).scalar()
        assert count == 2
        assert revoked == 1

    # Logout revokes current session and clears cookies
    old_access = tc.cookies.get("vcse_admin_access")
    assert tc.post("/api/v1/admin/auth/logout").status_code == 200
    assert tc.get("/api/v1/admin/auth/me").status_code == 401
    # Replaying revoked access cookie MUST fail with 401
    assert tc.get("/api/v1/admin/auth/me", cookies={"vcse_admin_access": old_access}).status_code == 401


def test_moderator_login_and_rbac(client):
    tc, _ = client
    # Admin cannot log in via Moderator endpoint
    assert tc.post("/api/v1/moderator/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"}).status_code == 401

    res = tc.post("/api/v1/moderator/auth/login", json={"email": "mod1@visioncse.in", "password": "ModOne@2026"})
    assert res.status_code == 200
    assert res.json()["user"]["role"] == "moderator"
    assert tc.get("/api/v1/rbac/moderator-only").status_code == 200
    assert tc.get("/api/v1/rbac/staff").status_code == 200
    assert tc.get("/api/v1/rbac/admin-only").status_code == 401
    assert tc.get("/api/v1/rbac/user-only").status_code == 401
    assert tc.get("/api/v1/admin/sessions").status_code == 401


def test_user_login_change_password_and_session_revoke(client):
    tc, _ = client
    res = tc.post("/api/v1/user/auth/login", json={"email": "user1@manit.edu", "password": "UserOne@2026"})
    assert res.status_code == 200
    assert res.json()["user"]["must_change_password"] is True
    assert tc.get("/api/v1/rbac/user-only").status_code == 200
    assert tc.get("/api/v1/rbac/staff").status_code == 401
    assert tc.get("/api/v1/rbac/admin-only").status_code == 401

    # Change password works and old password stops working
    cp = tc.post("/api/v1/user/auth/change-password", json={"current_password": "UserOne@2026", "new_password": "NewStrongPassword@99"})
    assert cp.status_code == 200
    assert tc.get("/api/v1/user/auth/me").json()["must_change_password"] is False
    tc.post("/api/v1/user/auth/logout")
    assert tc.post("/api/v1/user/auth/login", json={"email": "user1@manit.edu", "password": "UserOne@2026"}).status_code == 401
    assert tc.post("/api/v1/user/auth/login", json={"email": "user1@manit.edu", "password": "NewStrongPassword@99"}).status_code == 200


def test_login_rate_limit(client):
    tc, _ = client
    for _ in range(5):
        r = tc.post("/api/v1/admin/auth/login", json={"email": "admin2@visioncse.in", "password": "bad"})
        assert r.status_code == 401
    blocked = tc.post("/api/v1/admin/auth/login", json={"email": "admin2@visioncse.in", "password": "AdminTwo@2026"})
    assert blocked.status_code == 429
