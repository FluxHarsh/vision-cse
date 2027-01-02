import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import (
    AuthRealm,
    clear_auth_cookies,
    clear_login_failures,
    create_access_token,
    generate_refresh_token,
    get_realm_config,
    hash_password,
    hash_token,
    needs_rehash,
    record_login_failure,
    check_login_throttle,
    set_auth_cookies,
    utc_now,
    verify_password,
)
from app.models.auth import AuthSession, StaffUser, User
from app.schemas.auth import IdentityResponse


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _issue_session_and_cookies(
    db: Session,
    request: Request,
    response: Response,
    realm: AuthRealm,
    subject_id: str,
    email: str,
) -> AuthSession:
    session_id = str(uuid.uuid4())
    jti = uuid.uuid4().hex
    raw_refresh = generate_refresh_token()
    refresh_expires = utc_now() + timedelta(days=settings.refresh_token_expire_days)

    db_session = AuthSession(
        id=session_id,
        subject_id=subject_id,
        realm=realm.value,
        access_jti=jti,
        refresh_token_hash=hash_token(raw_refresh),
        ip_address=_client_ip(request),
        user_agent=(request.headers.get("user-agent") or "")[:500] or None,
        expires_at=refresh_expires,
        revoked_at=None,
    )
    db.add(db_session)
    db.commit()
    db.refresh(db_session)

    access_token, _ = create_access_token(
        realm=realm,
        subject_id=subject_id,
        email=email,
        session_id=session_id,
        jti=jti,
    )
    set_auth_cookies(response, realm, access_token, raw_refresh)
    return db_session


def login_staff_realm(
    db: Session,
    request: Request,
    response: Response,
    realm: AuthRealm,
    email: str,
    password: str,
) -> IdentityResponse:
    if realm not in (AuthRealm.ADMIN, AuthRealm.MODERATOR):
        raise ValueError("Invalid staff realm")

    normalized = email.strip().lower()
    throttle_key = f"{realm.value}:{_client_ip(request)}:{normalized}"
    check_login_throttle(throttle_key)

    allowed_roles = ("admin", "superadmin") if realm == AuthRealm.ADMIN else ("moderator",)
    account = db.scalar(
        select(StaffUser).where(StaffUser.email == normalized, StaffUser.role.in_(allowed_roles))
    )
    if not account or not verify_password(password, account.password_hash):
        record_login_failure(throttle_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not account.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated.",
        )

    clear_login_failures(throttle_key)

    if needs_rehash(account.password_hash):
        account.password_hash = hash_password(password)
        db.commit()

    _issue_session_and_cookies(db, request, response, realm, account.id, account.email)
    return IdentityResponse(
        id=account.id,
        full_name=account.full_name,
        email=account.email,
        role=account.role,
        is_active=account.is_active,
        must_change_password=False,
        created_at=account.created_at,
    )


def login_user_realm(
    db: Session,
    request: Request,
    response: Response,
    email: str,
    password: str,
) -> IdentityResponse:
    normalized = email.strip().lower()
    throttle_key = f"user:{_client_ip(request)}:{normalized}"
    check_login_throttle(throttle_key)

    account = db.scalar(select(User).where(User.email == normalized))
    if not account or not verify_password(password, account.password_hash):
        record_login_failure(throttle_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not account.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated.",
        )

    clear_login_failures(throttle_key)

    if needs_rehash(account.password_hash):
        account.password_hash = hash_password(password)
        db.commit()

    _issue_session_and_cookies(db, request, response, AuthRealm.USER, account.id, account.email)
    return IdentityResponse(
        id=account.id,
        full_name=account.full_name,
        email=account.email,
        role=AuthRealm.USER.value,
        is_active=account.is_active,
        must_change_password=account.must_change_password,
        created_at=account.created_at,
    )


def rotate_realm_session(
    db: Session,
    request: Request,
    response: Response,
    realm: AuthRealm,
) -> IdentityResponse:
    cfg = get_realm_config(realm)
    raw_refresh = request.cookies.get(cfg.refresh_cookie)
    if not raw_refresh:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh cookie missing.")

    token_hash = hash_token(raw_refresh)
    db_session = db.scalar(
        select(AuthSession).where(AuthSession.refresh_token_hash == token_hash, AuthSession.realm == realm.value)
    )
    if not db_session:
        clear_auth_cookies(response, realm)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token.")

    if db_session.revoked_at is not None or _as_utc(db_session.expires_at) <= utc_now():
        clear_auth_cookies(response, realm)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has expired or been revoked.")

    # Verify backing account is still active
    if realm in (AuthRealm.ADMIN, AuthRealm.MODERATOR):
        allowed_roles = ("admin", "superadmin") if realm == AuthRealm.ADMIN else ("moderator",)
        account = db.scalar(
            select(StaffUser).where(StaffUser.id == db_session.subject_id, StaffUser.role.in_(allowed_roles))
        )
        if not account or not account.is_active:
            db_session.revoked_at = utc_now()
            db.commit()
            clear_auth_cookies(response, realm)
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account no longer active.")
        identity = IdentityResponse(
            id=account.id,
            full_name=account.full_name,
            email=account.email,
            role=account.role,
            is_active=account.is_active,
            must_change_password=False,
            created_at=account.created_at,
        )
    else:
        user_acc = db.scalar(select(User).where(User.id == db_session.subject_id))
        if not user_acc or not user_acc.is_active:
            db_session.revoked_at = utc_now()
            db.commit()
            clear_auth_cookies(response, realm)
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account no longer active.")
        identity = IdentityResponse(
            id=user_acc.id,
            full_name=user_acc.full_name,
            email=user_acc.email,
            role=AuthRealm.USER.value,
            is_active=user_acc.is_active,
            must_change_password=user_acc.must_change_password,
            created_at=user_acc.created_at,
        )

    # Rotate: revoke old session and issue a brand-new session + token pair
    db_session.revoked_at = utc_now()
    db.commit()

    _issue_session_and_cookies(db, request, response, realm, identity.id, identity.email)
    return identity


def logout_realm_session(db: Session, request: Request, response: Response, realm: AuthRealm) -> None:
    cfg = get_realm_config(realm)
    raw_refresh = request.cookies.get(cfg.refresh_cookie)
    if raw_refresh:
        token_hash = hash_token(raw_refresh)
        db_session = db.scalar(
            select(AuthSession).where(AuthSession.refresh_token_hash == token_hash, AuthSession.realm == realm.value)
        )
        if db_session and db_session.revoked_at is None:
            db_session.revoked_at = utc_now()
            db.commit()
    clear_auth_cookies(response, realm)


def revoke_all_subject_sessions(db: Session, subject_id: str, realm: AuthRealm, except_session_id: str | None = None) -> None:
    now = utc_now()
    sessions = db.scalars(
        select(AuthSession).where(
            AuthSession.subject_id == subject_id,
            AuthSession.realm == realm.value,
            AuthSession.revoked_at.is_(None),
        )
    ).all()
    for s in sessions:
        if except_session_id and s.id == except_session_id:
            continue
        s.revoked_at = now
    db.commit()
