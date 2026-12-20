import hashlib
import secrets
import time
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from enum import Enum
from typing import Literal

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import HTTPException, Response, status

from app.core.config import settings


class AuthRealm(str, Enum):
    ADMIN = "admin"
    MODERATOR = "moderator"
    USER = "user"


@dataclass(frozen=True)
class RealmConfig:
    realm: AuthRealm
    secret: str
    audience: str
    access_cookie: str
    refresh_cookie: str


def get_realm_config(realm: AuthRealm) -> RealmConfig:
    if realm == AuthRealm.ADMIN:
        return RealmConfig(
            realm=AuthRealm.ADMIN,
            secret=settings.admin_jwt_secret,
            audience="vcse-admin",
            access_cookie="vcse_admin_access",
            refresh_cookie="vcse_admin_refresh",
        )
    if realm == AuthRealm.MODERATOR:
        return RealmConfig(
            realm=AuthRealm.MODERATOR,
            secret=settings.moderator_jwt_secret,
            audience="vcse-moderator",
            access_cookie="vcse_mod_access",
            refresh_cookie="vcse_mod_refresh",
        )
    return RealmConfig(
        realm=AuthRealm.USER,
        secret=settings.user_jwt_secret,
        audience="vcse-user",
        access_cookie="vcse_user_access",
        refresh_cookie="vcse_user_refresh",
    )


# ==================== ARGON2ID PASSWORD HASHING ====================
_ph = PasswordHasher(time_cost=2, memory_cost=65536, parallelism=2)


def hash_password(plain_password: str) -> str:
    return _ph.hash(plain_password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return _ph.verify(password_hash, plain_password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def needs_rehash(password_hash: str) -> bool:
    try:
        return _ph.check_needs_rehash(password_hash)
    except InvalidHashError:
        return False


# ==================== OPAQUE TOKEN HASHING ====================
def generate_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


# ==================== REALM-ISOLATED JWT SIGN / VERIFY ====================
def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def create_access_token(realm: AuthRealm, subject_id: str, email: str, session_id: str, jti: str) -> tuple[str, datetime]:
    cfg = get_realm_config(realm)
    now = utc_now()
    expires = now + timedelta(minutes=settings.access_token_expire_minutes)
    payload = {
        "sub": subject_id,
        "email": email,
        "role": realm.value,
        "sid": session_id,
        "jti": jti,
        "typ": "access",
        "iss": settings.jwt_issuer,
        "aud": cfg.audience,
        "iat": int(now.timestamp()),
        "exp": int(expires.timestamp()),
    }
    token = jwt.encode(payload, cfg.secret, algorithm=settings.jwt_algorithm)
    return token, expires


def decode_access_token(realm: AuthRealm, token: str) -> dict:
    cfg = get_realm_config(realm)
    try:
        payload = jwt.decode(
            token,
            cfg.secret,
            algorithms=[settings.jwt_algorithm],
            audience=cfg.audience,
            issuer=settings.jwt_issuer,
            options={"require": ["sub", "role", "sid", "jti", "typ", "exp", "iat", "iss", "aud"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired. Please sign in again.") from exc
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication token.") from exc

    if payload.get("typ") != "access" or payload.get("role") != realm.value:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token realm mismatch.")
    return payload


# ==================== HTTPONLY COOKIE HELPERS ====================
def _samesite() -> Literal["lax", "strict", "none"]:
    val = settings.cookie_samesite.lower()
    if val in ("lax", "strict", "none"):
        return val  # type: ignore[return-value]
    return "lax"


def set_auth_cookies(response: Response, realm: AuthRealm, access_token: str, refresh_token: str) -> None:
    cfg = get_realm_config(realm)
    common = {
        "httponly": True,
        "secure": settings.cookie_secure,
        "samesite": _samesite(),
        "path": "/api/v1",
    }
    if settings.cookie_domain:
        common["domain"] = settings.cookie_domain

    response.set_cookie(
        key=cfg.access_cookie,
        value=access_token,
        max_age=settings.access_token_expire_minutes * 60,
        **common,
    )
    response.set_cookie(
        key=cfg.refresh_cookie,
        value=refresh_token,
        max_age=settings.refresh_token_expire_days * 86400,
        **common,
    )


def clear_auth_cookies(response: Response, realm: AuthRealm) -> None:
    cfg = get_realm_config(realm)
    kwargs: dict = {"path": "/api/v1", "httponly": True, "samesite": _samesite(), "secure": settings.cookie_secure}
    if settings.cookie_domain:
        kwargs["domain"] = settings.cookie_domain
    response.delete_cookie(key=cfg.access_cookie, **kwargs)
    response.delete_cookie(key=cfg.refresh_cookie, **kwargs)


# ==================== SIMPLE LOGIN BRUTE-FORCE THROTTLE ====================
_failed_attempts: dict[str, list[float]] = defaultdict(list)
_WINDOW_SECONDS = 60.0
_MAX_FAILURES = 5


def check_login_throttle(key: str) -> None:
    now = time.monotonic()
    recent = [t for t in _failed_attempts[key] if now - t < _WINDOW_SECONDS]
    _failed_attempts[key] = recent
    if len(recent) >= _MAX_FAILURES:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed login attempts. Please wait 60 seconds and try again.",
        )


def record_login_failure(key: str) -> None:
    _failed_attempts[key].append(time.monotonic())


def clear_login_failures(key: str) -> None:
    _failed_attempts.pop(key, None)
