from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from app.auth.dependencies import AuthenticatedPrincipal, require_admin, require_moderator
from app.core.database import get_db
from app.models.auth import StaffUser
from app.models.event import Event
from app.models.team import EventTeam, EventTeamMember, TeamTask
from app.schemas.team import (
    StaffSummaryOut,
    TeamCreateRequest,
    TeamMembersUpdateRequest,
    TeamOut,
    TeamTaskCreateRequest,
    TeamTaskOut,
    TeamUpdateRequest,
)


def _ensure_staff_exists(db: Session, staff_id: str) -> StaffUser:
    staff = db.scalar(select(StaffUser).where(StaffUser.id == staff_id))
    if not staff:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Staff user not found: {staff_id}")
    return staff


def _build_team_out(db: Session, team: EventTeam) -> TeamOut:
    event = db.scalar(select(Event).where(Event.id == team.event_id))
    leader = db.scalar(select(StaffUser).where(StaffUser.id == team.leader_id))
    member_rows = db.scalars(
        select(StaffUser)
        .join(EventTeamMember, EventTeamMember.staff_user_id == StaffUser.id)
        .where(EventTeamMember.team_id == team.id)
        .order_by(StaffUser.full_name.asc())
    ).all()
    tasks = db.scalars(
        select(TeamTask).where(TeamTask.team_id == team.id).order_by(TeamTask.created_at.asc())
    ).all()

    return TeamOut(
        id=team.id,
        event_id=team.event_id,
        event_title=event.title if event else "Unknown Event",
        name=team.name,
        work_description=team.work_description,
        leader=StaffSummaryOut.model_validate(leader),
        members=[StaffSummaryOut.model_validate(m) for m in member_rows],
        tasks=[
            TeamTaskOut(
                id=tk.id,
                team_id=tk.team_id,
                title=tk.title,
                instructions=tk.instructions,
                assigned_by=tk.assigned_by,
                created_at=tk.created_at,
            )
            for tk in tasks
        ],
        created_at=team.created_at,
    )


def _sync_members(db: Session, team_id: str, leader_id: str, requested_ids: list[str]) -> None:
    unique_ids = list(dict.fromkeys([leader_id, *requested_ids]))
    for sid in unique_ids:
        _ensure_staff_exists(db, sid)
    db.execute(delete(EventTeamMember).where(EventTeamMember.team_id == team_id))
    for sid in unique_ids:
        db.add(EventTeamMember(team_id=team_id, staff_user_id=sid))


# ==================== ADMIN TEAMS & TASKS (ADMIN ONLY) ====================
admin_teams_router = APIRouter(prefix="/api/v1/admin", tags=["Admin Teams & Tasks"])


@admin_teams_router.get("/staff-users", response_model=list[StaffSummaryOut])
def admin_list_staff_users(
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    rows = db.scalars(select(StaffUser).order_by(StaffUser.role.asc(), StaffUser.full_name.asc())).all()
    return [StaffSummaryOut.model_validate(r) for r in rows]


def _build_teams_out(db: Session, teams: list[EventTeam]) -> list[TeamOut]:
    if not teams:
        return []
    team_ids = [t.id for t in teams]
    event_ids = {t.event_id for t in teams}
    events_map = {e.id: e.title for e in db.scalars(select(Event).where(Event.id.in_(event_ids))).all()}
    members_rows = db.execute(
        select(EventTeamMember.team_id, StaffUser)
        .join(StaffUser, StaffUser.id == EventTeamMember.staff_user_id)
        .where(EventTeamMember.team_id.in_(team_ids))
        .order_by(StaffUser.full_name.asc())
    ).all()
    members_by_team: dict[str, list[StaffSummaryOut]] = {tid: [] for tid in team_ids}
    staff_by_id: dict[str, StaffSummaryOut] = {}
    for tid, staff in members_rows:
        summary = StaffSummaryOut.model_validate(staff)
        members_by_team[tid].append(summary)
        staff_by_id[staff.id] = summary
    missing_leaders = {t.leader_id for t in teams if t.leader_id not in staff_by_id}
    if missing_leaders:
        for staff in db.scalars(select(StaffUser).where(StaffUser.id.in_(missing_leaders))).all():
            staff_by_id[staff.id] = StaffSummaryOut.model_validate(staff)
    tasks_by_team: dict[str, list[TeamTaskOut]] = {tid: [] for tid in team_ids}
    for tk in db.scalars(
        select(TeamTask).where(TeamTask.team_id.in_(team_ids)).order_by(TeamTask.created_at.asc())
    ).all():
        tasks_by_team[tk.team_id].append(
            TeamTaskOut(
                id=tk.id,
                team_id=tk.team_id,
                title=tk.title,
                instructions=tk.instructions,
                assigned_by=tk.assigned_by,
                created_at=tk.created_at,
            )
        )
    return [
        TeamOut(
            id=t.id,
            event_id=t.event_id,
            event_title=events_map.get(t.event_id, "Unknown Event"),
            name=t.name,
            work_description=t.work_description,
            leader=staff_by_id[t.leader_id],
            members=members_by_team[t.id],
            tasks=tasks_by_team[t.id],
            created_at=t.created_at,
        )
        for t in teams
    ]


@admin_teams_router.get("/teams", response_model=list[TeamOut])
def admin_list_teams(
    event_id: str | None = Query(default=None),
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    stmt = select(EventTeam).order_by(EventTeam.created_at.desc())
    if event_id:
        stmt = stmt.where(EventTeam.event_id == event_id)
    teams = db.scalars(stmt).all()
    return _build_teams_out(db, list(teams))


@admin_teams_router.post("/teams", response_model=TeamOut, status_code=status.HTTP_201_CREATED)
def admin_create_team(
    body: TeamCreateRequest,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == body.event_id))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    _ensure_staff_exists(db, body.leader_id)

    team = EventTeam(
        event_id=body.event_id,
        name=body.name.strip(),
        work_description=body.work_description.strip(),
        leader_id=body.leader_id,
    )
    db.add(team)
    db.flush()
    _sync_members(db, team.id, body.leader_id, body.member_ids)
    db.commit()
    db.refresh(team)
    return _build_team_out(db, team)


@admin_teams_router.patch("/teams/{team_id}", response_model=TeamOut)
def admin_update_team(
    team_id: str,
    body: TeamUpdateRequest,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    team = db.scalar(select(EventTeam).where(EventTeam.id == team_id))
    if not team:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found.")

    if body.name is not None:
        team.name = body.name.strip()
    if body.work_description is not None:
        team.work_description = body.work_description.strip()
    if body.leader_id is not None:
        _ensure_staff_exists(db, body.leader_id)
        team.leader_id = body.leader_id
        # Ensure new leader is also present in team_members
        existing = db.scalar(
            select(EventTeamMember).where(
                EventTeamMember.team_id == team.id,
                EventTeamMember.staff_user_id == body.leader_id,
            )
        )
        if not existing:
            db.add(EventTeamMember(team_id=team.id, staff_user_id=body.leader_id))

    db.commit()
    db.refresh(team)
    return _build_team_out(db, team)


@admin_teams_router.put("/teams/{team_id}/members", response_model=TeamOut)
def admin_set_team_members(
    team_id: str,
    body: TeamMembersUpdateRequest,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    team = db.scalar(select(EventTeam).where(EventTeam.id == team_id))
    if not team:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found.")
    _sync_members(db, team.id, team.leader_id, body.member_ids)
    db.commit()
    db.refresh(team)
    return _build_team_out(db, team)


@admin_teams_router.delete("/teams/{team_id}")
def admin_delete_team(
    team_id: str,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    team = db.scalar(select(EventTeam).where(EventTeam.id == team_id))
    if not team:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found.")
    db.delete(team)
    db.commit()
    return {"message": "Team deleted.", "id": team_id}


@admin_teams_router.post("/teams/{team_id}/tasks", response_model=TeamTaskOut, status_code=status.HTTP_201_CREATED)
def admin_assign_task(
    team_id: str,
    body: TeamTaskCreateRequest,
    admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    team = db.scalar(select(EventTeam).where(EventTeam.id == team_id))
    if not team:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found.")
    task = TeamTask(
        team_id=team.id,
        title=body.title.strip(),
        instructions=body.instructions.strip(),
        assigned_by=admin.id,
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    return TeamTaskOut(
        id=task.id,
        team_id=task.team_id,
        title=task.title,
        instructions=task.instructions,
        assigned_by=task.assigned_by,
        created_at=task.created_at,
    )


@admin_teams_router.delete("/teams/{team_id}/tasks/{task_id}")
def admin_delete_task(
    team_id: str,
    task_id: str,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    task = db.scalar(select(TeamTask).where(TeamTask.id == task_id, TeamTask.team_id == team_id))
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    db.delete(task)
    db.commit()
    return {"message": "Task removed.", "id": task_id}


# ==================== MODERATOR MY TEAMS (READ-ONLY) ====================
moderator_teams_router = APIRouter(prefix="/api/v1/moderator", tags=["Moderator Teams & Tasks"])


@moderator_teams_router.get("/teams", response_model=list[TeamOut])
def moderator_list_my_teams(
    moderator: AuthenticatedPrincipal = Depends(require_moderator),
    db: Session = Depends(get_db),
):
    member_team_ids = select(EventTeamMember.team_id).where(EventTeamMember.staff_user_id == moderator.id)
    teams = db.scalars(
        select(EventTeam)
        .where(or_(EventTeam.leader_id == moderator.id, EventTeam.id.in_(member_team_ids)))
        .order_by(EventTeam.created_at.desc())
    ).all()
    return _build_teams_out(db, list(teams))
