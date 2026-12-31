import csv
import io
import json
import re
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.dependencies import AuthenticatedPrincipal, require_admin, require_staff
from app.core.config import settings
from app.core.database import get_db
from app.core.security import hash_password
from app.models.auth import User
from app.models.event import Event
from app.models.registration import Coupon, ManitEmailVerification, PaymentSubmission, Registration
from app.schemas.registration import (
    ManitRegisterRequest,
    ManitRegisterResponse,
    ManitVerificationConfirmedResponse,
    ManitVerificationRequest,
    ManitVerificationRequestResponse,
    ManitVerifyLinkRequest,
    ManitVerifyOtpRequest,
    PublicStatusLookupResponse,
    RegistrationOut,
)
from app.services.event_lifecycle import get_registration_gate
from app.services.mailer import send_email
from app.services.manit_verification import (
    MAX_OTP_ATTEMPTS,
    OTP_EXPIRE_MINUTES,
    PROOF_EXPIRE_MINUTES,
    RESEND_COOLDOWN_SECONDS,
    as_utc,
    check_and_record_verification_throttle,
    generate_opaque_token,
    generate_otp_code,
    hash_opaque_token,
    hash_otp,
    normalize_and_validate_manit_identity,
    verify_otp_hash,
)
from app.services.pricing import (
    evaluate_coupon,
    generate_qr_token,
    generate_registration_code,
    generate_temp_password,
    get_base_fee_inr,
    get_coupon_qr_url,
    get_tier_qr_url,
    get_tier_upi_id,
    media_url as _media_url,
    resolve_tier,
)

# PRIVATE payment screenshot folder — NEVER mounted publicly
PRIVATE_PAYMENTS_DIR = Path(__file__).resolve().parents[3] / "uploads" / "private_payments"
PRIVATE_PAYMENTS_DIR.mkdir(parents=True, exist_ok=True)
ALLOWED_SS_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
MAX_SS_BYTES = 5 * 1024 * 1024
SAFE_SS_NAME_RE = re.compile(r"^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$")


def save_private_screenshot(upload: UploadFile) -> tuple[str, str]:
    ext = Path(upload.filename or "").suffix.lower()
    if ext not in ALLOWED_SS_EXTS:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Screenshot must be PNG, JPG, JPEG, or WEBP.")
    content = upload.file.read(MAX_SS_BYTES + 1)
    if len(content) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Screenshot file is empty.")
    if len(content) > MAX_SS_BYTES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Screenshot must be 5 MB or smaller.")
    stored_name = f"ss_{uuid.uuid4().hex}{ext}"
    (PRIVATE_PAYMENTS_DIR / stored_name).write_bytes(content)
    return stored_name, (upload.filename or stored_name)[:200]


def _to_reg_out(
    db: Session,
    r: Registration,
    *,
    event_title: str | None = None,
    latest_pay: PaymentSubmission | None = None,
    preload: bool = False,
) -> RegistrationOut:
    if not preload:
        ev = db.scalar(select(Event).where(Event.id == r.event_id))
        event_title = ev.title if ev else "Unknown Event"
        latest_pay = db.scalar(
            select(PaymentSubmission)
            .where(PaymentSubmission.registration_id == r.id)
            .order_by(PaymentSubmission.attempt_number.desc())
            .limit(1)
        )
    return RegistrationOut(
        id=r.id,
        registration_code=r.registration_code,
        event_id=r.event_id,
        event_title=event_title or "Unknown Event",
        user_id=r.user_id,
        full_name=r.full_name,
        email=r.email,
        phone=r.phone,
        participant_type=getattr(r, "participant_type", "outside") or "outside",
        scholar_number=getattr(r, "scholar_number", None),
        is_manit_verified=bool(getattr(r, "is_manit_verified", False)),
        email_verified_at=getattr(r, "email_verified_at", None),
        registration_mode=r.registration_mode,
        tier_key=getattr(r, "tier_key", None),
        team_size=int(getattr(r, "team_size", 1) or 1),
        team_name=r.team_name,
        team_members=list(r.team_members or []),
        custom_answers=dict(r.custom_answers or {}),
        coupon_code=r.coupon_code,
        base_amount_inr=r.base_amount_inr,
        discount_amount_inr=r.discount_amount_inr,
        final_amount_inr=r.final_amount_inr,
        status=r.status,
        qr_token=r.qr_token,
        latest_payment_status=latest_pay.status if latest_pay else None,
        latest_rejection_reason=latest_pay.rejection_reason if latest_pay else "",
        confirmed_at=r.confirmed_at,
        cancelled_at=r.cancelled_at,
        created_at=r.created_at,
    )


def _ensure_event_open_for_registration(db: Session, event: Event, participant_type: str | None = None) -> None:
    reg_open, reg_msg = get_registration_gate(event)
    if not reg_open:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=reg_msg)

    # Separate classroom capacities (NO overall cap; numbers never exposed publicly)
    if participant_type == "manit":
        manit_cap = int(getattr(event, "manit_capacity", 0) or 0)
        if manit_cap > 0:
            manit_count = db.scalar(
                select(func.count(Registration.id)).where(
                    Registration.event_id == event.id,
                    Registration.participant_type == "manit",
                    Registration.status != "cancelled",
                )
            ) or 0
            if manit_count >= manit_cap:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Registrations are currently full for MANIT students.",
                )
    elif participant_type == "outside":
        outside_cap = int(getattr(event, "outside_capacity", 0) or 0)
        if outside_cap > 0:
            outside_count = db.scalar(
                select(func.count(Registration.id)).where(
                    Registration.event_id == event.id,
                    Registration.participant_type == "outside",
                    Registration.status != "cancelled",
                )
            ) or 0
            if outside_count >= outside_cap:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Registrations are currently full for this event.",
                )


_BUILTIN_CUSTOM_KEYS = {
    "name", "full_name", "fullname", "your_name", "student_name", "participant_name",
    "email", "email_id", "email_address", "mail", "mail_id",
    "phone", "phone_no", "phone_number", "mobile", "mobile_no", "mobile_number",
    "contact", "contact_no", "contact_number",
}
_MANIT_BUILTIN_KEYS = {"scholar_no", "scholar_number", "scholar_id"}


def _norm_cf_key(raw: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", (raw or "").lower()).strip("_")


def _validate_required_custom_fields(event: Event, custom_answers: dict, participant_type: str) -> None:
    """Validate required custom fields applicable to the participant audience."""
    is_manit = participant_type == "manit"
    for field in event.custom_fields or []:
        if field.get("audience", "all") not in ("all", participant_type):
            continue
        key = _norm_cf_key(field.get("key", ""))
        label = _norm_cf_key(field.get("label", ""))
        if key in _BUILTIN_CUSTOM_KEYS or label in _BUILTIN_CUSTOM_KEYS:
            continue
        if is_manit and (key in _MANIT_BUILTIN_KEYS or label in _MANIT_BUILTIN_KEYS):
            continue
        if field.get("required") and not custom_answers.get(field.get("key")):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Required field missing: {field.get('label')}",
            )


def _validate_and_normalize_outside_team(
    event: Event,
    registration_type: str,
    leader_email: str,
    team_name: str,
    team_members: list,
    tier_key: str = "",
) -> tuple[str, dict, str | None, list[dict]]:
    """Validate single vs outside-only multi-tier team registration and require ALL member details."""
    reg_type = (registration_type or "individual").strip().lower()
    if reg_type not in ("individual", "team"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid registration type.")

    wanted_key = (tier_key or "").strip() or None
    tier = resolve_tier(event, tier_key=wanted_key, registration_type=reg_type)
    if not tier:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Selected registration tier does not exist.")

    required_size = max(1, int(tier["team_size"]))
    if required_size == 1:
        non_empty = [
            m for m in team_members
            if isinstance(m, dict) and (str(m.get("name", "")).strip() or str(m.get("email", "")).strip() or str(m.get("phone", "")).strip())
        ]
        if non_empty:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Individual registration cannot include extra team members. Choose a Team tier instead.",
            )
        return "individual", tier, None, []

    # Team registration (outside only)
    if not bool(getattr(event, "team_registration_enabled", False)) and len(event.registration_tiers or []) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Team registration is not enabled for this event.",
        )

    clean_team_name = team_name.strip()
    if len(clean_team_name) < 2:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter your team name.")

    required_extra = required_size - 1
    if len(team_members) != required_extra:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{tier['label']} requires details for all {required_size} members (leader + {required_extra} teammate(s)).",
        )

    seen_emails = {leader_email.strip().lower()}
    normalized: list[dict] = []
    for idx, raw in enumerate(team_members, start=2):
        if not isinstance(raw, dict):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Member {idx} details are invalid.")
        m_name = str(raw.get("name") or raw.get("full_name") or "").strip()
        m_email = str(raw.get("email") or "").strip().lower()
        m_phone = str(raw.get("phone") or "").strip()
        if len(m_name) < 2:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Member {idx} full name is required.")
        if "@" not in m_email or "." not in m_email.split("@")[-1]:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Member {idx} valid email is required.")
        if len(re.sub(r"\D", "", m_phone)) < 7:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Member {idx} valid phone number is required.")
        if m_email in seen_emails:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Duplicate email in team: {m_email}.")
        seen_emails.add(m_email)
        normalized.append({"name": m_name, "email": m_email, "phone": m_phone})

    return "team", tier, clean_team_name, normalized


def _get_or_create_participant_user(db: Session, full_name: str, normalized_email: str) -> tuple[User, str | None]:
    user_acc = db.scalar(select(User).where(User.email == normalized_email))
    temp_pw = None
    if not user_acc:
        temp_pw = generate_temp_password()
        user_acc = User(
            full_name=full_name.strip(),
            email=normalized_email,
            password_hash=hash_password(temp_pw),
            is_active=True,
            must_change_password=True,
        )
        db.add(user_acc)
        db.flush()
    return user_acc, temp_pw


def _client_ip(request: Request) -> str:
    forwarded = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
    if forwarded:
        return forwarded[:64]
    return (request.client.host if request.client else "unknown")[:64]


# ==================== PUBLIC REGISTRATION & STATUS RESUBMIT ====================
public_reg_router = APIRouter(prefix="/api/v1/public", tags=["Public Registration"])


@public_reg_router.post("/events/{event_id}/register", status_code=status.HTTP_201_CREATED)
def public_register_for_event(
    event_id: str,
    full_name: str = Form(...),
    email: str = Form(...),
    phone: str = Form(""),
    registration_type: str = Form("individual"),
    tier_key: str = Form(""),
    team_name: str = Form(""),
    team_members_json: str = Form("[]"),
    custom_answers_json: str = Form("{}"),
    coupon_code: str = Form(""),
    screenshot: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id, Event.is_published.is_(True)))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    _ensure_event_open_for_registration(db, event, "outside")

    normalized_email = email.strip().lower()
    if len(re.sub(r"\D", "", phone)) < 7:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A valid mobile number is required.")
    if "@" not in normalized_email or len(full_name.strip()) < 2:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Valid full name and email are required.")

    existing = db.scalar(
        select(Registration).where(Registration.event_id == event.id, Registration.email == normalized_email)
    )
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This email is already registered for this event.")

    try:
        custom_answers = json.loads(custom_answers_json) if custom_answers_json else {}
        team_members = json.loads(team_members_json) if team_members_json else []
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid JSON payload.") from exc

    # Enforce required custom fields and single vs outside-only team rules
    _validate_required_custom_fields(event, custom_answers, "outside")
    if not isinstance(team_members, list):
        team_members = []
    effective_mode, selected_tier, clean_team_name, clean_team_members = _validate_and_normalize_outside_team(
        event, registration_type, normalized_email, team_name, team_members, tier_key=tier_key
    )
    resolved_tier_key = selected_tier["key"]
    resolved_team_size = int(selected_tier["team_size"])

    # Server-side pricing (Tier fee) + coupon validation
    base_amt = get_base_fee_inr(event, effective_mode, resolved_tier_key)
    discount_amt = 0
    final_amt = base_amt
    applied_coupon = None

    if coupon_code.strip():
        valid, coupon, disc, final_val, msg = evaluate_coupon(
            db, event, coupon_code, effective_mode, resolved_tier_key
        )
        if not valid or not coupon:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=msg)
        applied_coupon = coupon
        discount_amt = disc
        final_amt = final_val

    confirm_immediately = (not event.is_paid) or final_amt == 0
    if not confirm_immediately and screenshot is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please upload your payment screenshot to complete registration.",
        )

    reg_code = generate_registration_code()
    qr_token = generate_qr_token(reg_code)
    now = datetime.now(timezone.utc)
    user_id = None

    if applied_coupon:
        applied_coupon.used_count += 1

    if confirm_immediately:
        user_acc, temp_pw = _get_or_create_participant_user(db, full_name, normalized_email)
        user_id = user_acc.id

    reg = Registration(
        registration_code=reg_code,
        event_id=event.id,
        user_id=user_id,
        full_name=full_name.strip(),
        email=normalized_email,
        phone=phone.strip(),
        participant_type="outside",
        scholar_number=None,
        is_manit_verified=False,
        email_verified_at=None,
        registration_mode=effective_mode,
        tier_key=resolved_tier_key,
        team_size=resolved_team_size,
        team_name=clean_team_name,
        team_members=clean_team_members,
        custom_answers=custom_answers if isinstance(custom_answers, dict) else {},
        coupon_id=applied_coupon.id if applied_coupon else None,
        coupon_code=applied_coupon.code if applied_coupon else None,
        base_amount_inr=base_amt,
        discount_amount_inr=discount_amt,
        final_amount_inr=final_amt,
        status="confirmed" if confirm_immediately else "under_review",
        qr_token=qr_token,
        confirmed_at=now if confirm_immediately else None,
    )
    db.add(reg)
    db.flush()

    if not confirm_immediately and screenshot is not None:
        stored_name, orig_name = save_private_screenshot(screenshot)
        db.add(
            PaymentSubmission(
                registration_id=reg.id,
                event_id=event.id,
                amount_inr=final_amt,
                screenshot_filename=stored_name,
                original_filename=orig_name,
                attempt_number=1,
                status="submitted",
            )
        )

    db.commit()
    db.refresh(reg)

    if confirm_immediately:
        body = (
            f"Hi {reg.full_name},\n\n"
            f"Your registration for {event.title} is confirmed!\n"
            f"Registration ID: {reg.registration_code}\n"
            f"Login Email: {reg.email}\n"
            + (f"Password: {temp_pw}\n\n" if temp_pw else "Use your existing account password to log in.\n\n")
            + f"Log in at {settings.frontend_base_url}/login"
        )
        send_email(
            db,
            recipient_email=reg.email,
            subject=f"Registration Confirmed — {event.title}",
            body_text=body,
            email_type="registration_confirmed_password",
            event_id=event.id,
            contains_secret=bool(temp_pw),
        )
    else:
        send_email(
            db,
            recipient_email=reg.email,
            subject=f"Registration Received — {event.title} ({reg.registration_code})",
            body_text=(
                f"Hi {reg.full_name},\n\n"
                f"We received your registration ({reg.registration_code}) and payment screenshot for ₹{final_amt}.\n"
                f"Once verified, we will email your login password."
            ),
            email_type="payment_screenshot_received",
            event_id=event.id,
        )

    return {
        "message": "Registration confirmed!" if confirm_immediately else "Registration submitted. Screenshot awaiting verification.",
        "registration_code": reg.registration_code,
        "status": reg.status,
        "final_amount_inr": reg.final_amount_inr,
    }


# ==================== MANIT FREE REGISTRATION (@stu.manit.ac.in OTP + MAGIC LINK) ====================
@public_reg_router.post(
    "/events/{event_id}/manit/request-verification",
    response_model=ManitVerificationRequestResponse,
)
def manit_request_verification(
    event_id: str,
    body: ManitVerificationRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id, Event.is_published.is_(True)))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    if not bool(getattr(event, "free_for_manit", True)):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="MANIT student registration is not enabled for this event.",
        )
    _ensure_event_open_for_registration(db, event, "manit")

    scholar_no, normalized_email = normalize_and_validate_manit_identity(
        raw_email=body.email,
        raw_scholar_number=body.scholar_number,
    )

    existing = db.scalar(
        select(Registration).where(
            Registration.event_id == event.id,
            (Registration.email == normalized_email) | (Registration.scholar_number == scholar_no),
        )
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Scholar number {scholar_no} ({normalized_email}) is already registered for this event ({existing.registration_code}).",
        )

    now = datetime.now(timezone.utc)
    # Enforce per-challenge resend cooldown
    latest_ch = db.scalar(
        select(ManitEmailVerification)
        .where(
            ManitEmailVerification.event_id == event.id,
            ManitEmailVerification.email == normalized_email,
            ManitEmailVerification.consumed_at.is_(None),
        )
        .order_by(ManitEmailVerification.created_at.desc())
        .limit(1)
    )
    if latest_ch is not None:
        elapsed = (now - as_utc(latest_ch.created_at)).total_seconds()
        if elapsed < RESEND_COOLDOWN_SECONDS:
            wait_sec = max(1, int(RESEND_COOLDOWN_SECONDS - elapsed))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Please wait {wait_sec}s before requesting another verification email.",
            )

    ip_addr = _client_ip(request)
    check_and_record_verification_throttle(f"manit:{ip_addr}:{normalized_email}")

    # Invalidate any prior unconsumed verification challenges for this event + email
    prior_rows = db.scalars(
        select(ManitEmailVerification).where(
            ManitEmailVerification.event_id == event.id,
            ManitEmailVerification.email == normalized_email,
            ManitEmailVerification.consumed_at.is_(None),
        )
    ).all()
    for row in prior_rows:
        row.consumed_at = now

    challenge_id = str(uuid.uuid4())
    otp_code = generate_otp_code()
    raw_link_token = generate_opaque_token()

    challenge = ManitEmailVerification(
        id=challenge_id,
        event_id=event.id,
        scholar_number=scholar_no,
        email=normalized_email,
        otp_hash=hash_otp(challenge_id, otp_code),
        link_token_hash=hash_opaque_token(raw_link_token),
        proof_token_hash=None,
        attempts=0,
        max_attempts=MAX_OTP_ATTEMPTS,
        expires_at=now + timedelta(minutes=OTP_EXPIRE_MINUTES),
        verified_at=None,
        proof_expires_at=None,
        consumed_at=None,
        ip_address=ip_addr,
        created_at=now,
    )
    db.add(challenge)
    db.commit()

    verify_url = f"{settings.frontend_base_url.rstrip('/')}/events/{event.id}/register/manit?token={raw_link_token}"
    email_body = (
        f"Hi MANIT Student,\n\n"
        f"You requested MANIT student verification for {event.title}.\n\n"
        f"Scholar Number: {scholar_no}\n"
        f"Verification Code: {otp_code}\n\n"
        f"Enter the 6-digit code above on the registration page, OR click the direct verification link below (valid for {OTP_EXPIRE_MINUTES} minutes):\n\n"
        f"{verify_url}\n\n"
        f"If you did not request this, you can safely ignore this email."
    )
    mode = send_email(
        db,
        recipient_email=normalized_email,
        subject=f"Verify MANIT Email — {event.title}",
        body_text=email_body,
        email_type="manit_email_verification",
        event_id=event.id,
        contains_secret=True,
        action_url=verify_url,
        action_label="Verify MANIT Email & Continue",
    )

    return ManitVerificationRequestResponse(
        message=f"Verification code and direct link sent to {normalized_email}.",
        email=normalized_email,
        scholar_number=scholar_no,
        expires_in_seconds=OTP_EXPIRE_MINUTES * 60,
        resend_after_seconds=RESEND_COOLDOWN_SECONDS,
        delivery_mode=mode,
    )


def _manit_pricing_payload(event: Event) -> tuple[bool, int, str, str | None]:
    fee = int(getattr(event, "manit_fee_inr", 0) or 0)
    is_paid = bool(getattr(event, "manit_is_paid", False)) and fee > 0
    if not is_paid:
        return False, 0, "", None
    upi_id = str(getattr(event, "manit_upi_id", "") or event.upi_id or "").strip()
    qr_url = _media_url(getattr(event, "manit_upi_qr_filename", None) or event.upi_qr_filename)
    return True, fee, upi_id, qr_url


def _issue_proof_token(db: Session, challenge: ManitEmailVerification, now: datetime) -> str:
    raw_proof = generate_opaque_token()
    if challenge.verified_at is None:
        challenge.verified_at = now
    challenge.proof_token_hash = hash_opaque_token(raw_proof)
    challenge.proof_expires_at = now + timedelta(minutes=PROOF_EXPIRE_MINUTES)
    db.commit()
    return raw_proof


@public_reg_router.post(
    "/events/{event_id}/manit/verify-otp",
    response_model=ManitVerificationConfirmedResponse,
)
def manit_verify_otp(
    event_id: str,
    body: ManitVerifyOtpRequest,
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id, Event.is_published.is_(True)))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    if not bool(getattr(event, "free_for_manit", True)):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="MANIT student registration is not enabled for this event.",
        )

    scholar_no, normalized_email = normalize_and_validate_manit_identity(
        raw_email=body.email,
        raw_scholar_number=body.scholar_number,
    )

    now = datetime.now(timezone.utc)
    challenge = db.scalar(
        select(ManitEmailVerification)
        .where(
            ManitEmailVerification.event_id == event.id,
            ManitEmailVerification.email == normalized_email,
            ManitEmailVerification.consumed_at.is_(None),
        )
        .order_by(ManitEmailVerification.created_at.desc())
        .limit(1)
    )
    if not challenge:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active verification request found. Please request a new code.",
        )
    if as_utc(challenge.expires_at) <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verification code has expired. Please request a new code.",
        )
    if challenge.attempts >= challenge.max_attempts:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many incorrect OTP attempts. Please request a new verification email.",
        )

    if not verify_otp_hash(challenge.id, body.otp, challenge.otp_hash):
        challenge.attempts += 1
        remaining = max(0, challenge.max_attempts - challenge.attempts)
        db.commit()
        if remaining == 0:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many incorrect OTP attempts. Please request a new verification email.",
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid verification code. {remaining} attempt(s) remaining.",
        )

    proof_token = _issue_proof_token(db, challenge, now)
    m_paid, m_fee, m_upi, m_qr = _manit_pricing_payload(event)
    return ManitVerificationConfirmedResponse(
        message="MANIT student email verified! Complete the registration form below.",
        verification_token=proof_token,
        email=challenge.email,
        scholar_number=challenge.scholar_number or scholar_no,
        expires_in_seconds=PROOF_EXPIRE_MINUTES * 60,
        manit_is_paid=m_paid,
        manit_fee_inr=m_fee,
        manit_upi_id=m_upi,
        manit_upi_qr_url=m_qr,
    )


@public_reg_router.post(
    "/events/{event_id}/manit/verify-link",
    response_model=ManitVerificationConfirmedResponse,
)
def manit_verify_link(
    event_id: str,
    body: ManitVerifyLinkRequest,
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id, Event.is_published.is_(True)))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    if not bool(getattr(event, "free_for_manit", True)):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="MANIT student registration is not enabled for this event.",
        )

    now = datetime.now(timezone.utc)
    token_hash = hash_opaque_token(body.token)
    challenge = db.scalar(
        select(ManitEmailVerification).where(
            ManitEmailVerification.event_id == event.id,
            ManitEmailVerification.link_token_hash == token_hash,
        )
    )
    if not challenge or challenge.consumed_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or already-used verification link. Please request a new email.",
        )

    # Allow refresh/re-open if already verified and proof window is still active
    link_expired = as_utc(challenge.expires_at) <= now
    proof_still_valid = challenge.proof_expires_at is not None and as_utc(challenge.proof_expires_at) > now
    if link_expired and not proof_still_valid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This verification link has expired. Please request a new verification email.",
        )

    proof_token = _issue_proof_token(db, challenge, now)
    m_paid, m_fee, m_upi, m_qr = _manit_pricing_payload(event)
    return ManitVerificationConfirmedResponse(
        message="MANIT student email verified via direct link! Complete the registration form below.",
        verification_token=proof_token,
        email=challenge.email,
        scholar_number=challenge.scholar_number,
        expires_in_seconds=PROOF_EXPIRE_MINUTES * 60,
        manit_is_paid=m_paid,
        manit_fee_inr=m_fee,
        manit_upi_id=m_upi,
        manit_upi_qr_url=m_qr,
    )


@public_reg_router.post(
    "/events/{event_id}/manit/register",
    response_model=ManitRegisterResponse,
    status_code=status.HTTP_201_CREATED,
)
def manit_complete_registration(
    event_id: str,
    body: ManitRegisterRequest,
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id, Event.is_published.is_(True)))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    if not bool(getattr(event, "free_for_manit", True)):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="MANIT student registration is not enabled for this event.",
        )
    _ensure_event_open_for_registration(db, event, "manit")
    m_paid, m_fee, _m_upi, _m_qr = _manit_pricing_payload(event)
    if m_paid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"This event requires a MANIT registration fee of ₹{m_fee}. Please upload your payment screenshot to complete registration.",
        )

    now = datetime.now(timezone.utc)
    proof_hash = hash_opaque_token(body.verification_token)
    challenge = db.scalar(
        select(ManitEmailVerification).where(
            ManitEmailVerification.event_id == event.id,
            ManitEmailVerification.proof_token_hash == proof_hash,
        )
    )
    if (
        not challenge
        or challenge.verified_at is None
        or challenge.consumed_at is not None
        or challenge.proof_expires_at is None
        or as_utc(challenge.proof_expires_at) <= now
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email verification has expired or was already used. Please verify your @stu.manit.ac.in email again.",
        )

    full_name = body.full_name.strip()
    if len(re.sub(r"\D", "", body.phone)) < 7:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A valid mobile number is required.")
    if len(full_name) < 2:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter your full name.")

    existing = db.scalar(
        select(Registration).where(
            Registration.event_id == event.id,
            (Registration.email == challenge.email) | (Registration.scholar_number == challenge.scholar_number),
        )
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Scholar number {challenge.scholar_number} is already registered for this event ({existing.registration_code}).",
        )

    # Team registration is strictly for outside college students only
    if body.team_name.strip() or (isinstance(body.team_members, list) and len(body.team_members) > 0):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Team registration is available for outside college students only. MANIT students register individually.",
        )

    custom_answers = body.custom_answers if isinstance(body.custom_answers, dict) else {}
    _validate_required_custom_fields(event, custom_answers, "manit")

    base_amt = event.fee_inr if event.is_paid else 0
    reg_code = generate_registration_code()
    qr_token = generate_qr_token(reg_code)
    user_acc, temp_pw = _get_or_create_participant_user(db, full_name, challenge.email)

    reg = Registration(
        registration_code=reg_code,
        event_id=event.id,
        user_id=user_acc.id,
        full_name=full_name,
        email=challenge.email,
        phone=body.phone.strip(),
        participant_type="manit",
        scholar_number=challenge.scholar_number,
        is_manit_verified=True,
        email_verified_at=as_utc(challenge.verified_at),
        registration_mode="individual",
        team_name=None,
        team_members=[],
        custom_answers=custom_answers,
        coupon_id=None,
        coupon_code=None,
        base_amount_inr=base_amt,
        discount_amount_inr=base_amt,
        final_amount_inr=0,
        status="confirmed",
        qr_token=qr_token,
        confirmed_at=now,
    )
    challenge.consumed_at = now
    db.add(reg)
    db.commit()
    db.refresh(reg)

    confirm_body = (
        f"Hi {reg.full_name},\n\n"
        f"Your FREE MANIT student registration for {event.title} is confirmed!\n"
        f"Registration ID: {reg.registration_code}\n"
        f"Scholar Number: {reg.scholar_number}\n"
        f"Login Email: {reg.email}\n"
        + (f"Password: {temp_pw}\n\n" if temp_pw else "Use your existing account password to log in.\n\n")
        + f"Amount Paid: ₹0 (MANIT Bhopal Student Waiver)\n"
        + f"Sign in at {settings.frontend_base_url.rstrip('/')}/login to access your QR pass and event resources."
    )
    send_email(
        db,
        recipient_email=reg.email,
        subject=f"MANIT Registration Confirmed — {event.title}",
        body_text=confirm_body,
        email_type="manit_registration_confirmed",
        event_id=event.id,
        contains_secret=bool(temp_pw),
    )

    return ManitRegisterResponse(
        message="MANIT free registration confirmed!",
        registration_code=reg.registration_code,
        status=reg.status,
        final_amount_inr=0,
        participant_type="manit",
        scholar_number=challenge.scholar_number,
        email=reg.email,
        qr_token=reg.qr_token,
    )


@public_reg_router.post(
    "/events/{event_id}/manit/register-paid",
    response_model=ManitRegisterResponse,
    status_code=status.HTTP_201_CREATED,
)
def manit_complete_paid_registration(
    event_id: str,
    verification_token: str = Form(...),
    full_name: str = Form(...),
    phone: str = Form(""),
    custom_answers_json: str = Form("{}"),
    team_name: str = Form(""),
    team_members_json: str = Form("[]"),
    coupon_code: str = Form(""),
    screenshot: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id, Event.is_published.is_(True)))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    if not bool(getattr(event, "free_for_manit", True)):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="MANIT student registration is not enabled for this event.",
        )
    _ensure_event_open_for_registration(db, event, "manit")

    m_paid, m_fee, _m_upi, _m_qr = _manit_pricing_payload(event)
    if not m_paid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This event is free for MANIT students. Use the free MANIT registration endpoint.",
        )

    now = datetime.now(timezone.utc)
    proof_hash = hash_opaque_token(verification_token.strip())
    challenge = db.scalar(
        select(ManitEmailVerification).where(
            ManitEmailVerification.event_id == event.id,
            ManitEmailVerification.proof_token_hash == proof_hash,
        )
    )
    if (
        not challenge
        or challenge.verified_at is None
        or challenge.consumed_at is not None
        or challenge.proof_expires_at is None
        or as_utc(challenge.proof_expires_at) <= now
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email verification has expired or was already used. Please verify your @stu.manit.ac.in email again.",
        )

    clean_name = full_name.strip()
    if len(re.sub(r"\D", "", phone)) < 7:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A valid mobile number is required.")
    if len(clean_name) < 2:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter your full name.")

    try:
        custom_answers = json.loads(custom_answers_json) if custom_answers_json else {}
        team_members = json.loads(team_members_json) if team_members_json else []
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid JSON payload.") from exc

    # MANIT paid registration is strictly constant single fee: NO team, NO coupon
    if team_name.strip() or (isinstance(team_members, list) and len(team_members) > 0):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Team registration is not allowed for MANIT students. Register individually.",
        )
    if coupon_code.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Discount coupons are not applicable to the flat MANIT student fee.",
        )

    existing = db.scalar(
        select(Registration).where(
            Registration.event_id == event.id,
            (Registration.email == challenge.email) | (Registration.scholar_number == challenge.scholar_number),
        )
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Scholar number {challenge.scholar_number} is already registered for this event ({existing.registration_code}).",
        )

    _validate_required_custom_fields(event, custom_answers if isinstance(custom_answers, dict) else {}, "manit")

    stored_name, orig_name = save_private_screenshot(screenshot)
    reg_code = generate_registration_code()
    qr_token = generate_qr_token(reg_code)

    reg = Registration(
        registration_code=reg_code,
        event_id=event.id,
        user_id=None,
        full_name=clean_name,
        email=challenge.email,
        phone=phone.strip(),
        participant_type="manit",
        scholar_number=challenge.scholar_number,
        is_manit_verified=True,
        email_verified_at=as_utc(challenge.verified_at),
        registration_mode="individual",
        tier_key="individual",
        team_size=1,
        team_name=None,
        team_members=[],
        custom_answers=custom_answers if isinstance(custom_answers, dict) else {},
        coupon_id=None,
        coupon_code=None,
        base_amount_inr=m_fee,
        discount_amount_inr=0,
        final_amount_inr=m_fee,
        status="under_review",
        qr_token=qr_token,
        confirmed_at=None,
    )
    challenge.consumed_at = now
    db.add(reg)
    db.flush()

    db.add(
        PaymentSubmission(
            registration_id=reg.id,
            event_id=event.id,
            amount_inr=m_fee,
            screenshot_filename=stored_name,
            original_filename=orig_name,
            attempt_number=1,
            status="submitted",
        )
    )
    db.commit()
    db.refresh(reg)

    send_email(
        db,
        recipient_email=reg.email,
        subject=f"Payment Received — Under Review — {event.title} ({reg.registration_code})",
        body_text=(
            f"Hi {reg.full_name},\n\n"
            f"We received your MANIT student registration ({reg.registration_code}) and payment screenshot for ₹{m_fee}.\n"
            f"Scholar Number: {reg.scholar_number}\n\n"
            f"Our team will verify your payment shortly and email your login password and QR pass once approved."
        ),
        email_type="payment_screenshot_received",
        event_id=event.id,
    )

    return ManitRegisterResponse(
        message="MANIT registration submitted! Your payment screenshot is under review.",
        registration_code=reg.registration_code,
        status=reg.status,
        final_amount_inr=reg.final_amount_inr,
        participant_type="manit",
        scholar_number=challenge.scholar_number,
        email=reg.email,
        qr_token="",
    )


@public_reg_router.get("/registrations/status", response_model=PublicStatusLookupResponse)
def public_lookup_registration_status(
    code: str = Query(...),
    email: str = Query(...),
    db: Session = Depends(get_db),
):
    reg = db.scalar(
        select(Registration).where(
            Registration.registration_code == code.strip().upper(),
            Registration.email == email.strip().lower(),
        )
    )
    if not reg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No registration found matching that ID and email.")
    ev = db.scalar(select(Event).where(Event.id == reg.event_id))
    latest = db.scalar(
        select(PaymentSubmission)
        .where(PaymentSubmission.registration_id == reg.id)
        .order_by(PaymentSubmission.attempt_number.desc())
        .limit(1)
    )
    resolved_qr: str | None = None
    resolved_upi = ev.upi_id if ev else ""
    if ev and reg.final_amount_inr > 0:
        if getattr(reg, "participant_type", "outside") == "manit":
            resolved_upi = str(getattr(ev, "manit_upi_id", "") or ev.upi_id or "").strip()
            resolved_qr = _media_url(getattr(ev, "manit_upi_qr_filename", None) or ev.upi_qr_filename)
        else:
            tier_obj = resolve_tier(ev, tier_key=getattr(reg, "tier_key", None), registration_type=reg.registration_mode)
            resolved_upi = get_tier_upi_id(ev, tier_obj)
            if reg.coupon_id:
                cp = db.scalar(select(Coupon).where(Coupon.id == reg.coupon_id))
                resolved_qr = get_coupon_qr_url(cp, getattr(reg, "tier_key", None))
            if not resolved_qr:
                resolved_qr = get_tier_qr_url(ev, tier_obj)
    return PublicStatusLookupResponse(
        registration_id=reg.id,
        registration_code=reg.registration_code,
        event_id=reg.event_id,
        event_title=ev.title if ev else "Event",
        full_name=reg.full_name,
        email=reg.email,
        final_amount_inr=reg.final_amount_inr,
        status=reg.status,
        allow_payment_resubmit=bool(ev and ev.allow_payment_resubmit),
        latest_payment_status=latest.status if latest else None,
        latest_rejection_reason=latest.rejection_reason if latest else "",
        latest_attempt=latest.attempt_number if latest else 0,
        upi_id=resolved_upi,
        upi_qr_url=resolved_qr,
    )


@public_reg_router.post("/registrations/resubmit")
def public_resubmit_screenshot(
    code: str = Form(...),
    email: str = Form(...),
    screenshot: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    reg = db.scalar(
        select(Registration).where(
            Registration.registration_code == code.strip().upper(),
            Registration.email == email.strip().lower(),
        )
    )
    if not reg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Registration not found.")
    ev = db.scalar(select(Event).where(Event.id == reg.event_id))
    if not ev or not ev.allow_payment_resubmit:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Resubmission is not enabled for this event.")
    if reg.status != "rejected":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only rejected registrations can resubmit payment proof.")

    prev_attempts = db.scalar(
        select(func.max(PaymentSubmission.attempt_number)).where(PaymentSubmission.registration_id == reg.id)
    ) or 0
    stored_name, orig_name = save_private_screenshot(screenshot)
    db.add(
        PaymentSubmission(
            registration_id=reg.id,
            event_id=reg.event_id,
            amount_inr=reg.final_amount_inr,
            screenshot_filename=stored_name,
            original_filename=orig_name,
            attempt_number=prev_attempts + 1,
            status="submitted",
        )
    )
    reg.status = "under_review"
    db.commit()
    return {"message": "Updated payment screenshot submitted for review.", "attempt_number": prev_attempts + 1}


# ==================== STAFF REGISTRATIONS (ADMIN & MODERATOR) ====================
staff_reg_router = APIRouter(prefix="/api/v1/staff/registrations", tags=["Staff Registrations"])


@staff_reg_router.get("", response_model=list[RegistrationOut])
def staff_list_registrations(
    event_id: str | None = Query(default=None),
    reg_status: str | None = Query(default=None, alias="status"),
    participant_type: str | None = Query(default=None),
    search: str | None = Query(default=None),
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    stmt = select(Registration).order_by(Registration.created_at.desc())
    if event_id:
        stmt = stmt.where(Registration.event_id == event_id)
    if reg_status and reg_status != "all":
        stmt = stmt.where(Registration.status == reg_status)
    if participant_type and participant_type in ("manit", "outside"):
        stmt = stmt.where(Registration.participant_type == participant_type)
    rows = db.scalars(stmt).all()
    if search and search.strip():
        q = search.strip().lower()
        rows = [
            r for r in rows
            if q in r.full_name.lower()
            or q in r.email.lower()
            or q in r.registration_code.lower()
            or (r.scholar_number and q in r.scholar_number.lower())
        ]
    if not rows:
        return []
    event_ids = {r.event_id for r in rows}
    events_map = {
        e.id: e.title
        for e in db.scalars(select(Event).where(Event.id.in_(event_ids))).all()
    }
    reg_ids = [r.id for r in rows]
    latest_pay_map: dict[str, PaymentSubmission] = {}
    for p in db.scalars(
        select(PaymentSubmission)
        .where(PaymentSubmission.registration_id.in_(reg_ids))
        .order_by(PaymentSubmission.attempt_number.desc())
    ).all():
        if p.registration_id not in latest_pay_map:
            latest_pay_map[p.registration_id] = p
    return [
        _to_reg_out(
            db,
            r,
            event_title=events_map.get(r.event_id, "Unknown Event"),
            latest_pay=latest_pay_map.get(r.id),
            preload=True,
        )
        for r in rows
    ]


@staff_reg_router.get("/export")
def staff_export_registrations_csv(
    event_id: str | None = Query(default=None),
    reg_status: str | None = Query(default=None, alias="status"),
    participant_type: str | None = Query(default=None),
    search: str | None = Query(default=None),
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    stmt = select(Registration).order_by(Registration.created_at.desc())
    if event_id:
        stmt = stmt.where(Registration.event_id == event_id)
    if reg_status and reg_status != "all":
        stmt = stmt.where(Registration.status == reg_status)
    if participant_type and participant_type in ("manit", "outside"):
        stmt = stmt.where(Registration.participant_type == participant_type)
    rows = db.scalars(stmt).all()
    if search and search.strip():
        q = search.strip().lower()
        rows = [
            r for r in rows
            if q in r.full_name.lower()
            or q in r.email.lower()
            or q in r.registration_code.lower()
            or (r.scholar_number and q in r.scholar_number.lower())
        ]

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Reg Code", "Name", "Email", "Phone", "Type", "Scholar No", "MANIT Verified", "Mode", "Team Size", "Team", "Team Members", "Coupon", "Base INR", "Discount INR", "Final INR", "Status", "Created At"])
    for r in rows:
        members_str = "; ".join(
            f"{m.get('name', '')} <{m.get('email', '')}> ({m.get('phone', '')})".strip()
            for m in (r.team_members or [])
            if isinstance(m, dict)
        )
        writer.writerow([r.registration_code, r.full_name, r.email, r.phone, r.participant_type, r.scholar_number or "", "Yes" if r.is_manit_verified else "No", r.registration_mode, int(getattr(r, "team_size", 1) or 1), r.team_name or "", members_str, r.coupon_code or "", r.base_amount_inr, r.discount_amount_inr, r.final_amount_inr, r.status, r.created_at.isoformat()])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=vision-cse-registrations.csv"},
    )


@staff_reg_router.post("/{registration_id}/cancel")
def admin_cancel_registration(
    registration_id: str,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    reg = db.scalar(select(Registration).where(Registration.id == registration_id))
    if not reg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Registration not found.")
    reg.status = "cancelled"
    reg.cancelled_at = datetime.now(timezone.utc)
    db.commit()
    return {"message": "Registration cancelled.", "id": registration_id}
