from dataclasses import dataclass
from datetime import datetime, timezone

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import AuthRealm, decode_access_token, get_realm_config, utc_now
from app.models.auth import AuthSession, StaffUser, User


@dataclass(frozen=True)
class AuthenticatedPrincipal:
    id: str
    full_name: str
    email: str
    role: str
    realm: AuthRealm
    session_id: str
    is_active: bool
    must_change_password: bool
    created_at: datetime


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _extract_cookie_token(request: Request, realm: AuthRealm) -> str | None:
    cfg = get_realm_config(realm)
    return request.cookies.get(cfg.access_cookie)


def _verify_realm_session(db: Session, token: str, realm: AuthRealm) -> AuthenticatedPrincipal:
    payload = decode_access_token(realm, token)
    sid = payload["sid"]
    jti = payload["jti"]
    sub = payload["sub"]

    db_session = db.scalar(
        select(AuthSession).where(
            AuthSession.id == sid,
            AuthSession.access_jti == jti,
            AuthSession.subject_id == sub,
            AuthSession.realm == realm.value,
        )
    )
    if not db_session or db_session.revoked_at is not None or _as_utc(db_session.expires_at) <= utc_now():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session revoked or expired. Please sign in again.",
        )

    if realm in (AuthRealm.ADMIN, AuthRealm.MODERATOR):
        allowed_roles = ("admin", "superadmin") if realm == AuthRealm.ADMIN else ("moderator",)
        staff = db.scalar(select(StaffUser).where(StaffUser.id == sub, StaffUser.role.in_(allowed_roles)))
        if not staff or not staff.is_active:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account inactive or not found.")
        return AuthenticatedPrincipal(
            id=staff.id,
            full_name=staff.full_name,
            email=staff.email,
            role=staff.role,
            realm=realm,
            session_id=sid,
            is_active=staff.is_active,
            must_change_password=False,
            created_at=staff.created_at,
        )

    user = db.scalar(select(User).where(User.id == sub))
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account inactive or not found.")
    return AuthenticatedPrincipal(
        id=user.id,
        full_name=user.full_name,
        email=user.email,
        role=AuthRealm.USER.value,
        realm=AuthRealm.USER,
        session_id=sid,
        is_active=user.is_active,
        must_change_password=user.must_change_password,
        created_at=user.created_at,
    )


def require_admin(request: Request, db: Session = Depends(get_db)) -> AuthenticatedPrincipal:
    token = _extract_cookie_token(request, AuthRealm.ADMIN)
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Admin authentication required.")
    return _verify_realm_session(db, token, AuthRealm.ADMIN)


def require_superadmin(principal: AuthenticatedPrincipal = Depends(require_admin)) -> AuthenticatedPrincipal:
    if principal.role != "superadmin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Superadmin access required.")
    return principal


def require_moderator(request: Request, db: Session = Depends(get_db)) -> AuthenticatedPrincipal:
    token = _extract_cookie_token(request, AuthRealm.MODERATOR)
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Moderator authentication required.")
    return _verify_realm_session(db, token, AuthRealm.MODERATOR)


def require_staff(request: Request, db: Session = Depends(get_db)) -> AuthenticatedPrincipal:
    """Allows either an authenticated Admin OR an authenticated Moderator (blocks Users)."""
    admin_token = _extract_cookie_token(request, AuthRealm.ADMIN)
    if admin_token:
        return _verify_realm_session(db, admin_token, AuthRealm.ADMIN)
    mod_token = _extract_cookie_token(request, AuthRealm.MODERATOR)
    if mod_token:
        return _verify_realm_session(db, mod_token, AuthRealm.MODERATOR)
    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Admin or Moderator authentication required.")


def require_user(request: Request, db: Session = Depends(get_db)) -> AuthenticatedPrincipal:
    token = _extract_cookie_token(request, AuthRealm.USER)
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User authentication required.")
    return _verify_realm_session(db, token, AuthRealm.USER)
