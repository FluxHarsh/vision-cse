from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
import pytest

from app.core.database import Base, get_db
from app.core.security import _failed_attempts, hash_password
from app.main import app
from app.models.auth import StaffUser


@pytest.fixture()
def client():
    _failed_attempts.clear()
    eng = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    TestingSession = sessionmaker(bind=eng, autoflush=False, autocommit=False, expire_on_commit=False)
    Base.metadata.create_all(bind=eng)

    with TestingSession() as db:
        db.add_all([
            StaffUser(full_name="Super Admin", email="super@visioncse.in", password_hash=hash_password("SuperPass@1"), role="superadmin", is_active=True),
            StaffUser(full_name="Admin One", email="admin1@visioncse.in", password_hash=hash_password("AdminPass@1"), role="admin", is_active=True),
            StaffUser(full_name="Mod One", email="mod1@visioncse.in", password_hash=hash_password("ModPass@123"), role="moderator", is_active=True),
        ])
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


def test_superadmin_rbac_and_staff_management(client: TestClient):
    # Regular admin cannot access superadmin staff routes (403)
    assert client.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminPass@1"}).status_code == 200
    assert client.get("/api/v1/superadmin/staff").status_code == 403
    assert client.post("/api/v1/superadmin/staff", json={
        "full_name": "Nope", "email": "nope@visioncse.in", "role": "moderator", "password": "Password@1",
    }).status_code == 403
    client.post("/api/v1/admin/auth/logout")

    # Moderator cannot access superadmin staff routes (401 on admin cookie)
    assert client.post("/api/v1/moderator/auth/login", json={"email": "mod1@visioncse.in", "password": "ModPass@123"}).status_code == 200
    assert client.get("/api/v1/superadmin/staff").status_code == 401
    client.post("/api/v1/moderator/auth/logout")

    # Superadmin logs in via /api/v1/admin/auth/login and inherits ALL admin routes + staff CRUD
    login = client.post("/api/v1/admin/auth/login", json={"email": "super@visioncse.in", "password": "SuperPass@1"})
    assert login.status_code == 200
    assert login.json()["user"]["role"] == "superadmin"
    assert client.post("/api/v1/admin/auth/refresh").status_code == 200
    assert client.get("/api/v1/admin/events").status_code == 200

    staff_list = client.get("/api/v1/superadmin/staff")
    assert staff_list.status_code == 200
    assert len(staff_list.json()) == 3
    sa_id = next(s["id"] for s in staff_list.json() if s["role"] == "superadmin")

    # Create a new moderator
    created = client.post("/api/v1/superadmin/staff", json={
        "full_name": "New Mod", "email": "newmod@visioncse.in", "role": "moderator", "password": "NewModPass@1",
    })
    assert created.status_code == 201
    new_id = created.json()["id"]
    assert "password_hash" not in created.json()

    # Self-delete & self-deactivate blocked
    assert client.delete(f"/api/v1/superadmin/staff/{sa_id}").status_code == 400
    assert client.patch(f"/api/v1/superadmin/staff/{sa_id}", json={"is_active": False}).status_code == 400

    # Promote moderator -> admin, reset password, then deactivate & delete
    promoted = client.patch(f"/api/v1/superadmin/staff/{new_id}", json={"role": "admin"})
    assert promoted.status_code == 200 and promoted.json()["role"] == "admin"

    reset = client.post(f"/api/v1/superadmin/staff/{new_id}/reset-password", json={"new_password": "UpdatedPass@1"})
    assert reset.status_code == 200

    deact = client.patch(f"/api/v1/superadmin/staff/{new_id}", json={"is_active": False})
    assert deact.status_code == 200 and deact.json()["is_active"] is False

    # Confirm deactivated account cannot log in
    client.post("/api/v1/admin/auth/logout")
    assert client.post("/api/v1/admin/auth/login", json={"email": "newmod@visioncse.in", "password": "UpdatedPass@1"}).status_code == 403

    # Log back in as superadmin and delete
    assert client.post("/api/v1/admin/auth/login", json={"email": "super@visioncse.in", "password": "SuperPass@1"}).status_code == 200
    assert client.delete(f"/api/v1/superadmin/staff/{new_id}").status_code == 200
