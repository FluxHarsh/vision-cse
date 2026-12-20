import csv
import io
import json
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.dependencies import AuthenticatedPrincipal, require_admin, require_staff
from app.core.config import settings
from app.core.database import get_db
from app.core.security import hash_password
from app.models.auth import User
from app.models.event import Event
from app.models.registration import PaymentSubmission, Registration
from app.schemas.registration import PublicStatusLookupResponse, RegistrationOut
from app.services.mailer import send_email
from app.services.pricing import (
    evaluate_coupon,
    generate_qr_token,
    generate_registration_code,
    generate_temp_password,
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


def _to_reg_out(db: Session, r: Registration) -> RegistrationOut:
    ev = db.scalar(select(Event).where(Event.id == r.event_id))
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
        event_title=ev.title if ev else "Unknown Event",
        user_id=r.user_id,
        full_name=r.full_name,
        email=r.email,
        phone=r.phone,
        registration_mode=r.registration_mode,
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


# ==================== PUBLIC REGISTRATION & STATUS RESUBMIT ====================
public_reg_router = APIRouter(prefix="/api/v1/public", tags=["Public Registration"])


@public_reg_router.post("/events/{event_id}/register", status_code=status.HTTP_201_CREATED)
def public_register_for_event(
    event_id: str,
    full_name: str = Form(...),
    email: str = Form(...),
    phone: str = Form(""),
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
    if not event.registrations_enabled or event.is_archived or event.status == "closed":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Registrations are closed for this event.")

    # Auto-close if past reg_close_at (supports YYYY-MM-DD or ISO datetime strings)
    if event.reg_close_at and event.reg_close_at.strip():
        raw_close = event.reg_close_at.strip()
        try:
            if len(raw_close) == 10:
                close_dt = datetime.fromisoformat(f"{raw_close}T23:59:59+00:00")
            else:
                close_dt = datetime.fromisoformat(raw_close.replace("Z", "+00:00"))
                if close_dt.tzinfo is None:
                    close_dt = close_dt.replace(tzinfo=timezone.utc)
            if datetime.now(timezone.utc) > close_dt:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Registration deadline has passed for this event.",
                )
        except ValueError:
            pass  # ignore non-ISO display strings

    # Capacity check
    active_count = db.scalar(
        select(func.count(Registration.id)).where(
            Registration.event_id == event.id,
            Registration.status != "cancelled",
        )
    ) or 0
    if event.max_capacity > 0 and active_count >= event.max_capacity:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Event capacity has been reached.")

    normalized_email = email.strip().lower()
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

    # Enforce required custom fields
    for field in event.custom_fields or []:
        if field.get("required") and not custom_answers.get(field.get("key")):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Required field missing: {field.get('label')}",
            )

    # Server-side pricing + coupon validation
    base_amt = event.fee_inr if event.is_paid else 0
    discount_amt = 0
    final_amt = base_amt
    applied_coupon = None

    if coupon_code.strip():
        valid, coupon, disc, final_val, msg = evaluate_coupon(db, event, coupon_code)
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
        user_id = user_acc.id

    reg = Registration(
        registration_code=reg_code,
        event_id=event.id,
        user_id=user_id,
        full_name=full_name.strip(),
        email=normalized_email,
        phone=phone.strip(),
        registration_mode=event.registration_mode,
        team_name=team_name.strip() or None,
        team_members=team_members if isinstance(team_members, list) else [],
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
    search: str | None = Query(default=None),
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    stmt = select(Registration).order_by(Registration.created_at.desc())
    if event_id:
        stmt = stmt.where(Registration.event_id == event_id)
    if reg_status and reg_status != "all":
        stmt = stmt.where(Registration.status == reg_status)
    rows = db.scalars(stmt).all()
    if search and search.strip():
        q = search.strip().lower()
        rows = [r for r in rows if q in r.full_name.lower() or q in r.email.lower() or q in r.registration_code.lower()]
    return [_to_reg_out(db, r) for r in rows]


@staff_reg_router.get("/export")
def staff_export_registrations_csv(
    event_id: str | None = Query(default=None),
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    stmt = select(Registration).order_by(Registration.created_at.desc())
    if event_id:
        stmt = stmt.where(Registration.event_id == event_id)
    rows = db.scalars(stmt).all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Reg Code", "Name", "Email", "Phone", "Mode", "Team", "Coupon", "Base INR", "Discount INR", "Final INR", "Status", "Created At"])
    for r in rows:
        writer.writerow([r.registration_code, r.full_name, r.email, r.phone, r.registration_mode, r.team_name or "", r.coupon_code or "", r.base_amount_inr, r.discount_amount_inr, r.final_amount_inr, r.status, r.created_at.isoformat()])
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
