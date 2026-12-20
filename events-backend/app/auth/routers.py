import hashlib
import secrets
from datetime import timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.dependencies import (
    AuthenticatedPrincipal,
    require_admin,
    require_moderator,
    require_staff,
    require_user,
)
from app.auth.service import (
    login_staff_realm,
    login_user_realm,
    logout_realm_session,
    revoke_all_subject_sessions,
    rotate_realm_session,
)
from app.core.config import settings
from app.core.database import get_db
from app.core.security import AuthRealm, hash_password, utc_now, verify_password
from app.models.auth import AuthSession, PasswordResetToken, User
from app.schemas.auth import (
    AuthMessageResponse,
    ChangePasswordRequest,
    ForgotPasswordRequest,
    IdentityResponse,
    LoginRequest,
    ResetPasswordRequest,
    SessionOut,
)
from app.services.mailer import send_email


def _to_identity(p: AuthenticatedPrincipal) -> IdentityResponse:
    return IdentityResponse(
        id=p.id,
        full_name=p.full_name,
        email=p.email,
        role=p.role,
        is_active=p.is_active,
        must_change_password=p.must_change_password,
        created_at=p.created_at,
    )


# ==================== ADMIN AUTH (/api/v1/admin/auth) ====================
admin_auth_router = APIRouter(prefix="/api/v1/admin/auth", tags=["Admin Auth"])


@admin_auth_router.post("/login", response_model=AuthMessageResponse)
def admin_login(body: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    user = login_staff_realm(db, request, response, AuthRealm.ADMIN, body.email, body.password)
    return AuthMessageResponse(message="Admin login successful.", user=user)


@admin_auth_router.post("/refresh", response_model=AuthMessageResponse)
def admin_refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    user = rotate_realm_session(db, request, response, AuthRealm.ADMIN)
    return AuthMessageResponse(message="Admin session refreshed.", user=user)


@admin_auth_router.post("/logout", response_model=AuthMessageResponse)
def admin_logout(request: Request, response: Response, db: Session = Depends(get_db)):
    logout_realm_session(db, request, response, AuthRealm.ADMIN)
    return AuthMessageResponse(message="Admin logged out.")


@admin_auth_router.get("/me", response_model=IdentityResponse)
def admin_me(principal: AuthenticatedPrincipal = Depends(require_admin)):
    return _to_identity(principal)


# ==================== MODERATOR AUTH (/api/v1/moderator/auth) ====================
moderator_auth_router = APIRouter(prefix="/api/v1/moderator/auth", tags=["Moderator Auth"])


@moderator_auth_router.post("/login", response_model=AuthMessageResponse)
def moderator_login(body: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    user = login_staff_realm(db, request, response, AuthRealm.MODERATOR, body.email, body.password)
    return AuthMessageResponse(message="Moderator login successful.", user=user)


@moderator_auth_router.post("/refresh", response_model=AuthMessageResponse)
def moderator_refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    user = rotate_realm_session(db, request, response, AuthRealm.MODERATOR)
    return AuthMessageResponse(message="Moderator session refreshed.", user=user)


@moderator_auth_router.post("/logout", response_model=AuthMessageResponse)
def moderator_logout(request: Request, response: Response, db: Session = Depends(get_db)):
    logout_realm_session(db, request, response, AuthRealm.MODERATOR)
    return AuthMessageResponse(message="Moderator logged out.")


@moderator_auth_router.get("/me", response_model=IdentityResponse)
def moderator_me(principal: AuthenticatedPrincipal = Depends(require_moderator)):
    return _to_identity(principal)


# ==================== USER AUTH (/api/v1/user/auth) ====================
user_auth_router = APIRouter(prefix="/api/v1/user/auth", tags=["User Auth"])


@user_auth_router.post("/login", response_model=AuthMessageResponse)
def user_login(body: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    user = login_user_realm(db, request, response, body.email, body.password)
    return AuthMessageResponse(message="User login successful.", user=user)


@user_auth_router.post("/refresh", response_model=AuthMessageResponse)
def user_refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    user = rotate_realm_session(db, request, response, AuthRealm.USER)
    return AuthMessageResponse(message="User session refreshed.", user=user)


@user_auth_router.post("/logout", response_model=AuthMessageResponse)
def user_logout(request: Request, response: Response, db: Session = Depends(get_db)):
    logout_realm_session(db, request, response, AuthRealm.USER)
    return AuthMessageResponse(message="User logged out.")


@user_auth_router.get("/me", response_model=IdentityResponse)
def user_me(principal: AuthenticatedPrincipal = Depends(require_user)):
    return _to_identity(principal)


@user_auth_router.post("/change-password", response_model=AuthMessageResponse)
def user_change_password(
    body: ChangePasswordRequest,
    principal: AuthenticatedPrincipal = Depends(require_user),
    db: Session = Depends(get_db),
):
    acc = db.scalar(select(User).where(User.id == principal.id))
    if not acc or not verify_password(body.current_password, acc.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect.")
    acc.password_hash = hash_password(body.new_password)
    acc.must_change_password = False
    db.commit()
    # Revoke all OTHER active sessions for this user
    revoke_all_subject_sessions(db, acc.id, AuthRealm.USER, except_session_id=principal.session_id)
    return AuthMessageResponse(message="Password updated successfully.")


@user_auth_router.post("/forgot-password", response_model=AuthMessageResponse)
def user_forgot_password(body: ForgotPasswordRequest, db: Session = Depends(get_db)):
    # Always return a generic message to prevent email enumeration
    generic_msg = "If an account exists for that email, a password reset link has been sent."
    normalized = str(body.email).strip().lower()
    acc = db.scalar(select(User).where(User.email == normalized, User.is_active.is_(True)))
    if not acc:
        return AuthMessageResponse(message=generic_msg)

    # Invalidate prior unused reset tokens for this user
    now = utc_now()
    old_tokens = db.scalars(
        select(PasswordResetToken).where(PasswordResetToken.user_id == acc.id, PasswordResetToken.used_at.is_(None))
    ).all()
    for ot in old_tokens:
        ot.used_at = now

    raw_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    db.add(
        PasswordResetToken(
            user_id=acc.id,
            token_hash=token_hash,
            expires_at=now + timedelta(minutes=30),
        )
    )
    db.commit()

    reset_url = f"{settings.frontend_base_url.rstrip('/')}/reset-password?token={raw_token}"
    send_email(
        db,
        recipient_email=acc.email,
        subject="Reset Your Vision CSE Events Password",
        body_text=(
            f"Hi {acc.full_name},\n\n"
            f"We received a request to reset your Vision CSE Events password.\n"
            f"Click the link below to choose a new password (expires in 30 minutes):\n\n"
            f"{reset_url}\n\n"
            "If you did not request this, you can safely ignore this email."
        ),
        email_type="password_reset",
        contains_secret=True,
    )
    return AuthMessageResponse(message=generic_msg)


@user_auth_router.post("/reset-password", response_model=AuthMessageResponse)
def user_reset_password(body: ResetPasswordRequest, db: Session = Depends(get_db)):
    token_hash = hashlib.sha256(body.token.strip().encode("utf-8")).hexdigest()
    now = utc_now()
    row = db.scalar(select(PasswordResetToken).where(PasswordResetToken.token_hash == token_hash))
    if not row or row.used_at is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or already-used reset link.")
    exp = row.expires_at if row.expires_at.tzinfo is not None else row.expires_at.replace(tzinfo=timezone.utc)
    if exp <= now:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This reset link has expired. Please request a new one.")

    acc = db.scalar(select(User).where(User.id == row.user_id, User.is_active.is_(True)))
    if not acc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Account not found or inactive.")

    acc.password_hash = hash_password(body.new_password)
    acc.must_change_password = False
    row.used_at = now
    db.commit()
    revoke_all_subject_sessions(db, acc.id, AuthRealm.USER)
    return AuthMessageResponse(message="Password reset successfully. You can now sign in with your new password.")


# ==================== RBAC & SESSION MANAGEMENT (/api/v1/rbac, /api/v1/admin/sessions) ====================
rbac_router = APIRouter(tags=["RBAC & Sessions"])


@rbac_router.get("/api/v1/rbac/admin-only")
def check_admin_only(principal: AuthenticatedPrincipal = Depends(require_admin)):
    return {"access": "granted", "scope": "admin_only", "email": principal.email, "role": principal.role}


@rbac_router.get("/api/v1/rbac/moderator-only")
def check_moderator_only(principal: AuthenticatedPrincipal = Depends(require_moderator)):
    return {"access": "granted", "scope": "moderator_only", "email": principal.email, "role": principal.role}


@rbac_router.get("/api/v1/rbac/staff")
def check_staff(principal: AuthenticatedPrincipal = Depends(require_staff)):
    return {"access": "granted", "scope": "staff", "email": principal.email, "role": principal.role}


@rbac_router.get("/api/v1/rbac/user-only")
def check_user_only(principal: AuthenticatedPrincipal = Depends(require_user)):
    return {"access": "granted", "scope": "user_only", "email": principal.email, "role": principal.role}


@rbac_router.get("/api/v1/admin/sessions", response_model=list[SessionOut])
def list_sessions(_admin: AuthenticatedPrincipal = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.scalars(select(AuthSession).order_by(AuthSession.created_at.desc()).limit(100)).all()
    return rows


@rbac_router.post("/api/v1/admin/sessions/{session_id}/revoke")
def revoke_session(
    session_id: str,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    sess = db.scalar(select(AuthSession).where(AuthSession.id == session_id))
    if not sess:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
    sess.revoked_at = utc_now()
    db.commit()
    return {"message": "Session revoked.", "session_id": session_id}
