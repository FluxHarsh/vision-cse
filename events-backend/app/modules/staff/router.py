from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.auth.dependencies import AuthenticatedPrincipal, require_superadmin
from app.core.database import get_db
from app.core.security import hash_password, utc_now
from app.models.auth import AuthSession, StaffUser
from app.models.team import EventTeam
from app.schemas.staff import (
    StaffCreateRequest,
    StaffMemberOut,
    StaffResetPasswordRequest,
    StaffUpdateRequest,
)

superadmin_staff_router = APIRouter(prefix="/api/v1/superadmin/staff", tags=["Superadmin Staff Management"])

_ROLE_ORDER = {"superadmin": 0, "admin": 1, "moderator": 2}


def _revoke_staff_sessions(db: Session, staff_id: str) -> None:
    db.execute(
        update(AuthSession)
        .where(
            AuthSession.subject_id == staff_id,
            AuthSession.realm.in_(("admin", "moderator")),
            AuthSession.revoked_at.is_(None),
        )
        .values(revoked_at=utc_now())
    )


def _count_active_superadmins(db: Session) -> int:
    return int(
        db.scalar(
            select(func.count(StaffUser.id)).where(
                StaffUser.role == "superadmin",
                StaffUser.is_active.is_(True),
            )
        )
        or 0
    )


@superadmin_staff_router.get("", response_model=list[StaffMemberOut])
def superadmin_list_staff(
    _sa: AuthenticatedPrincipal = Depends(require_superadmin),
    db: Session = Depends(get_db),
):
    rows = list(db.scalars(select(StaffUser)).all())
    rows.sort(key=lambda r: (_ROLE_ORDER.get(r.role, 9), r.full_name.lower()))
    return [StaffMemberOut.model_validate(r) for r in rows]


@superadmin_staff_router.post("", response_model=StaffMemberOut, status_code=status.HTTP_201_CREATED)
def superadmin_create_staff(
    body: StaffCreateRequest,
    _sa: AuthenticatedPrincipal = Depends(require_superadmin),
    db: Session = Depends(get_db),
):
    normalized = str(body.email).strip().lower()
    existing = db.scalar(select(StaffUser).where(StaffUser.email == normalized))
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A staff account with email '{normalized}' already exists.",
        )
    member = StaffUser(
        full_name=body.full_name.strip(),
        email=normalized,
        password_hash=hash_password(body.password),
        role=body.role,
        is_active=True,
    )
    db.add(member)
    db.commit()
    db.refresh(member)
    return StaffMemberOut.model_validate(member)


@superadmin_staff_router.patch("/{staff_id}", response_model=StaffMemberOut)
def superadmin_update_staff(
    staff_id: str,
    body: StaffUpdateRequest,
    sa: AuthenticatedPrincipal = Depends(require_superadmin),
    db: Session = Depends(get_db),
):
    member = db.scalar(select(StaffUser).where(StaffUser.id == staff_id))
    if not member:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Staff account not found.")

    patch = body.model_dump(exclude_unset=True)
    if member.id == sa.id:
        if patch.get("is_active") is False:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot deactivate your own account.")
        if "role" in patch and patch["role"] != member.role:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot change your own role.")

    if member.role == "superadmin":
        if "role" in patch and patch["role"] != "superadmin":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Superadmin roles cannot be changed from this panel.",
            )
        if patch.get("is_active") is False and _count_active_superadmins(db) <= 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot deactivate the last active superadmin.",
            )

    revoke_needed = False
    if "full_name" in patch and patch["full_name"] is not None:
        member.full_name = patch["full_name"].strip()
    if "role" in patch and patch["role"] is not None and patch["role"] != member.role:
        member.role = patch["role"]
        revoke_needed = True
    if "is_active" in patch and patch["is_active"] is not None and patch["is_active"] != member.is_active:
        member.is_active = bool(patch["is_active"])
        if not member.is_active:
            revoke_needed = True

    if revoke_needed:
        _revoke_staff_sessions(db, member.id)
    db.commit()
    db.refresh(member)
    return StaffMemberOut.model_validate(member)


@superadmin_staff_router.post("/{staff_id}/reset-password")
def superadmin_reset_staff_password(
    staff_id: str,
    body: StaffResetPasswordRequest,
    _sa: AuthenticatedPrincipal = Depends(require_superadmin),
    db: Session = Depends(get_db),
):
    member = db.scalar(select(StaffUser).where(StaffUser.id == staff_id))
    if not member:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Staff account not found.")
    if member.role == "superadmin" and member.id != _sa.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cannot reset another superadmin's password from this panel.",
        )
    member.password_hash = hash_password(body.new_password)
    _revoke_staff_sessions(db, member.id)
    db.commit()
    return {"message": f"Password reset for {member.email}. Active sessions revoked."}


@superadmin_staff_router.delete("/{staff_id}")
def superadmin_delete_staff(
    staff_id: str,
    sa: AuthenticatedPrincipal = Depends(require_superadmin),
    db: Session = Depends(get_db),
):
    member = db.scalar(select(StaffUser).where(StaffUser.id == staff_id))
    if not member:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Staff account not found.")
    if member.id == sa.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot delete your own account.")
    if member.role == "superadmin":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Superadmin accounts cannot be deleted from this panel.",
        )

    led_team = db.scalar(select(EventTeam).where(EventTeam.leader_id == member.id))
    if led_team:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot delete {member.full_name} because they lead team '{led_team.name}'. Reassign the team leader first.",
        )

    _revoke_staff_sessions(db, member.id)
    db.delete(member)
    db.commit()
    return {"message": "Staff account deleted.", "id": staff_id}
