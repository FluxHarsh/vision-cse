import hashlib
import hmac
import re
import secrets
import time
from collections import defaultdict
from datetime import datetime, timezone

from fastapi import HTTPException, status

from app.core.config import settings

MANIT_STUDENT_DOMAIN = "stu.manit.ac.in"
SCHOLAR_NUMBER_RE = re.compile(r"^[0-9]{7,12}$")
MANIT_EMAIL_RE = re.compile(r"^([0-9]{7,12})@stu\.manit\.ac\.in$")

OTP_EXPIRE_MINUTES = 10
PROOF_EXPIRE_MINUTES = 30
RESEND_COOLDOWN_SECONDS = 60
MAX_OTP_ATTEMPTS = 5

_verif_requests: dict[str, list[float]] = defaultdict(list)
_THROTTLE_WINDOW_SECONDS = 600.0  # 10 minutes
_MAX_REQUESTS_PER_WINDOW = 5


def as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def normalize_and_validate_manit_identity(
    *,
    raw_email: str | None = None,
    raw_scholar_number: str | None = None,
) -> tuple[str, str]:
    """Validate and return (scholar_number, normalized_email) for MANIT Bhopal students.

    Format strictly enforced: <scholar_number>@stu.manit.ac.in (7-12 numeric digits).
    If both email and scholar_number are provided, they must match exactly.
    """
    email_in = (raw_email or "").strip().lower()
    scholar_in = (raw_scholar_number or "").strip().lower()

    # If the user pasted full email into the scholar number field, handle gracefully
    if scholar_in and "@" in scholar_in:
        if email_in and email_in != scholar_in:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Scholar number and student email do not match.",
            )
        email_in = scholar_in
        scholar_in = ""

    if not email_in and scholar_in:
        if not SCHOLAR_NUMBER_RE.match(scholar_in):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Enter a valid MANIT scholar number (7–12 digits, e.g. 231112001). Your email must be <scholar_number>@{MANIT_STUDENT_DOMAIN}.",
            )
        return scholar_in, f"{scholar_in}@{MANIT_STUDENT_DOMAIN}"

    if not email_in:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Please enter your MANIT student email (<scholar_number>@{MANIT_STUDENT_DOMAIN}).",
        )

    match = MANIT_EMAIL_RE.match(email_in)
    if not match:
        if email_in.endswith(f"@{MANIT_STUDENT_DOMAIN}"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"MANIT student email must start with your numeric scholar number (7–12 digits), e.g. 231112001@{MANIT_STUDENT_DOMAIN}.",
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Only official MANIT student emails ending with @{MANIT_STUDENT_DOMAIN} are eligible for free registration.",
        )

    derived_scholar = match.group(1)
    if scholar_in and scholar_in != derived_scholar:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Scholar number does not match the scholar number in your @stu.manit.ac.in email.",
        )

    return derived_scholar, email_in


def generate_otp_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def generate_opaque_token() -> str:
    return secrets.token_urlsafe(32)


def hash_otp(challenge_id: str, otp: str) -> str:
    msg = f"{challenge_id}:{otp.strip()}".encode("utf-8")
    key = settings.user_jwt_secret.encode("utf-8")
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def verify_otp_hash(challenge_id: str, otp: str, expected_hash: str) -> bool:
    computed = hash_otp(challenge_id, otp)
    return hmac.compare_digest(computed, expected_hash)


def hash_opaque_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.strip().encode("utf-8")).hexdigest()


def check_and_record_verification_throttle(key: str) -> None:
    now = time.monotonic()
    recent = [t for t in _verif_requests[key] if now - t < _THROTTLE_WINDOW_SECONDS]
    if len(recent) >= _MAX_REQUESTS_PER_WINDOW:
        _verif_requests[key] = recent
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many verification emails requested. Please wait a few minutes and try again.",
        )
    recent.append(now)
    _verif_requests[key] = recent


def clear_verification_throttle() -> None:
    _verif_requests.clear()
