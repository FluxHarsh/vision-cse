import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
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
        admin = StaffUser(full_name="Admin One", email="admin1@visioncse.in", password_hash=hash_password("AdminOne@2026"), role="admin")
        m1 = StaffUser(full_name="Mod One", email="mod1@visioncse.in", password_hash=hash_password("ModOne@2026"), role="moderator")
        m2 = StaffUser(full_name="Mod Two", email="mod2@visioncse.in", password_hash=hash_password("ModTwo@2026"), role="moderator")
        u1 = User(full_name="User One", email="user1@manit.edu", password_hash=hash_password("UserOne@2026"))
        db.add_all([admin, m1, m2, u1])
        db.commit()
        ids = {"admin": admin.id, "m1": m1.id, "m2": m2.id}

    def _override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_get_db
    with TestClient(app) as tc:
        yield tc, ids
    app.dependency_overrides.clear()


def test_teams_and_tasks_full_lifecycle_and_rbac(client):
    tc, ids = client

    # Login as Admin and create event
    assert tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"}).status_code == 200
    ev = tc.post("/api/v1/admin/events", json={"title": "AI Bootcamp", "is_active": True}).json()

    # Admin can list staff users without exposing password hashes
    staff_list = tc.get("/api/v1/admin/staff-users")
    assert staff_list.status_code == 200
    assert all("password_hash" not in s for s in staff_list.json())

    # Create team with Mod One as Leader (leader automatically added to members)
    t_res = tc.post("/api/v1/admin/teams", json={
        "event_id": ev["id"],
        "name": "Sponsorship",
        "work_description": "Coordinate event outreach & banners",
        "leader_id": ids["m1"],
        "member_ids": [],
    })
    assert t_res.status_code == 201, t_res.text
    team = t_res.json()
    assert team["leader"]["id"] == ids["m1"]
    assert [m["id"] for m in team["members"]] == [ids["m1"]]

    # Assign two tasks (no status/progress field)
    tk1 = tc.post(f"/api/v1/admin/teams/{team['id']}/tasks", json={"title": "Collect banner PNGs", "instructions": "Send to design team"})
    tk2 = tc.post(f"/api/v1/admin/teams/{team['id']}/tasks", json={"title": "Confirm booth tables"})
    assert tk1.status_code == 201 and tk2.status_code == 201
    assert "status" not in tk1.json()

    # Moderator One (logged in cleanly without Admin cookie) sees team & tasks; blocked from admin writes
    tc.post("/api/v1/admin/auth/logout")
    tc.post("/api/v1/moderator/auth/login", json={"email": "mod1@visioncse.in", "password": "ModOne@2026"})
    m1_teams = tc.get("/api/v1/moderator/teams")
    assert m1_teams.status_code == 200
    assert len(m1_teams.json()) == 1
    assert len(m1_teams.json()[0]["tasks"]) == 2
    assert tc.post(f"/api/v1/admin/teams/{team['id']}/tasks", json={"title": "Hack"}).status_code == 401
    tc.post("/api/v1/moderator/auth/logout")

    # Separate clean check: Moderator Two (NOT assigned) gets empty list & blocked from admin routes
    tc.post("/api/v1/moderator/auth/login", json={"email": "mod2@visioncse.in", "password": "ModTwo@2026"})
    assert tc.get("/api/v1/moderator/teams").json() == []
    assert tc.get("/api/v1/admin/teams").status_code == 401
    assert tc.get("/api/v1/admin/staff-users").status_code == 401
    assert tc.post(f"/api/v1/admin/teams/{team['id']}/tasks", json={"title": "Hack"}).status_code == 401
    tc.post("/api/v1/moderator/auth/logout")

    # Admin updates members to add Mod Two, then removes a task, then deletes team
    tc.post("/api/v1/admin/auth/login", json={"email": "admin1@visioncse.in", "password": "AdminOne@2026"})
    upd = tc.put(f"/api/v1/admin/teams/{team['id']}/members", json={"member_ids": [ids["m2"]]})
    assert upd.status_code == 200
    # Leader is ALWAYS kept even if omitted from member_ids
    member_ids = {m["id"] for m in upd.json()["members"]}
    assert member_ids == {ids["m1"], ids["m2"]}

    # Change leader to Mod Two
    chg = tc.patch(f"/api/v1/admin/teams/{team['id']}", json={"leader_id": ids["m2"]})
    assert chg.status_code == 200
    assert chg.json()["leader"]["id"] == ids["m2"]

    # Remove 1 task & delete team
    assert tc.delete(f"/api/v1/admin/teams/{team['id']}/tasks/{tk1.json()['id']}").status_code == 200
    assert len(tc.get("/api/v1/admin/teams").json()[0]["tasks"]) == 1
    assert tc.delete(f"/api/v1/admin/teams/{team['id']}").status_code == 200
    assert tc.get("/api/v1/admin/teams").json() == []
