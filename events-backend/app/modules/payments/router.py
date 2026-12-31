import csv
import io
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.dependencies import AuthenticatedPrincipal, require_staff
from app.core.config import settings
from app.core.database import get_db
from app.core.security import hash_password
from app.models.auth import User
from app.models.event import Event
from app.models.registration import PaymentSubmission, Registration
from app.modules.registrations.router import PRIVATE_PAYMENTS_DIR, SAFE_SS_NAME_RE
from app.schemas.registration import (
    PaymentActionResponse,
    PaymentOut,
    PaymentRejectRequest,
    PaymentSummaryResponse,
)
from app.services.mailer import send_email
from app.services.pricing import generate_temp_password


def _to_payment_out(
    db: Session,
    p: PaymentSubmission,
    *,
    reg: Registration | None = None,
    event_title: str | None = None,
    preload: bool = False,
) -> PaymentOut:
    if not preload:
        reg = db.scalar(select(Registration).where(Registration.id == p.registration_id))
        ev = db.scalar(select(Event).where(Event.id == p.event_id))
        event_title = ev.title if ev else "Unknown Event"
    return PaymentOut(
        id=p.id,
        registration_id=p.registration_id,
        registration_code=reg.registration_code if reg else "UNKNOWN",
        event_id=p.event_id,
        event_title=event_title or "Unknown Event",
        participant_name=reg.full_name if reg else "Unknown",
        participant_email=reg.email if reg else "",
        amount_inr=p.amount_inr,
        screenshot_url=f"/api/v1/staff/payments/{p.id}/screenshot",
        original_filename=p.original_filename,
        attempt_number=p.attempt_number,
        status=p.status,
        rejection_reason=p.rejection_reason,
        verified_by_name=p.verified_by_name,
        verified_at=p.verified_at,
        created_at=p.created_at,
    )


staff_payments_router = APIRouter(prefix="/api/v1/staff/payments", tags=["Staff Payment Verification"])


@staff_payments_router.get("", response_model=PaymentSummaryResponse)
def list_payments(
    event_id: str | None = Query(default=None),
    pay_status: str | None = Query(default=None, alias="status"),
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    base_stmt = select(PaymentSubmission).order_by(PaymentSubmission.created_at.desc())
    if event_id:
        base_stmt = base_stmt.where(PaymentSubmission.event_id == event_id)
    all_rows = db.scalars(base_stmt).all()

    pending_count = sum(1 for r in all_rows if r.status == "submitted")
    approved_count = sum(1 for r in all_rows if r.status == "approved")
    rejected_count = sum(1 for r in all_rows if r.status == "rejected")
    verified_total = sum(r.amount_inr for r in all_rows if r.status == "approved")

    filtered = all_rows if not pay_status or pay_status == "all" else [r for r in all_rows if r.status == pay_status]
    if filtered:
        reg_ids = {p.registration_id for p in filtered}
        event_ids = {p.event_id for p in filtered}
        regs_map = {r.id: r for r in db.scalars(select(Registration).where(Registration.id.in_(reg_ids))).all()}
        events_map = {e.id: e.title for e in db.scalars(select(Event).where(Event.id.in_(event_ids))).all()}
        payments_out = [
            _to_payment_out(
                db,
                p,
                reg=regs_map.get(p.registration_id),
                event_title=events_map.get(p.event_id, "Unknown Event"),
                preload=True,
            )
            for p in filtered
        ]
    else:
        payments_out = []
    return PaymentSummaryResponse(
        pending_count=pending_count,
        approved_count=approved_count,
        rejected_count=rejected_count,
        verified_collections_inr=verified_total,
        payments=payments_out,
    )


@staff_payments_router.get("/export")
def export_payments_csv(
    event_id: str | None = Query(default=None),
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    stmt = select(PaymentSubmission).order_by(PaymentSubmission.created_at.desc())
    if event_id:
        stmt = stmt.where(PaymentSubmission.event_id == event_id)
    rows = db.scalars(stmt).all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Reg Code", "Participant", "Email", "Amount INR", "Screenshot File", "Attempt", "Status", "Rejection Reason", "Verified By", "Verified At"])
    regs_map = (
        {r.id: r for r in db.scalars(select(Registration).where(Registration.id.in_({p.registration_id for p in rows}))).all()}
        if rows else {}
    )
    events_map = (
        {e.id: e.title for e in db.scalars(select(Event).where(Event.id.in_({p.event_id for p in rows}))).all()}
        if rows else {}
    )
    for p in rows:
        out = _to_payment_out(
            db,
            p,
            reg=regs_map.get(p.registration_id),
            event_title=events_map.get(p.event_id, "Unknown Event"),
            preload=True,
        )
        writer.writerow([out.registration_code, out.participant_name, out.participant_email, out.amount_inr, out.original_filename, out.attempt_number, out.status, out.rejection_reason, out.verified_by_name or "", out.verified_at.isoformat() if out.verified_at else ""])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=vision-cse-payments.csv"},
    )


@staff_payments_router.get("/{payment_id}/screenshot")
def stream_private_screenshot(
    payment_id: str,
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """Serves uploaded payment screenshot strictly to authenticated Admin or Moderator."""
    pay = db.scalar(select(PaymentSubmission).where(PaymentSubmission.id == payment_id))
    if not pay or not SAFE_SS_NAME_RE.match(pay.screenshot_filename):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Screenshot not found.")
    path = (PRIVATE_PAYMENTS_DIR / pay.screenshot_filename).resolve()
    if path.parent != PRIVATE_PAYMENTS_DIR.resolve() or not path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Screenshot file missing.")
    return FileResponse(path)


@staff_payments_router.post("/{payment_id}/approve", response_model=PaymentActionResponse)
def approve_payment(
    payment_id: str,
    staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    pay = db.scalar(select(PaymentSubmission).where(PaymentSubmission.id == payment_id))
    if not pay:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment submission not found.")
    if pay.status != "submitted":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Payment submission is already processed.")

    reg = db.scalar(select(Registration).where(Registration.id == pay.registration_id))
    ev = db.scalar(select(Event).where(Event.id == pay.event_id))
    if not reg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Registration not found.")

    now = datetime.now(timezone.utc)
    # Create participant account (if not already present) with crypto-random Argon2id password
    user_acc = db.scalar(select(User).where(User.email == reg.email))
    temp_pw = None
    if not user_acc:
        temp_pw = generate_temp_password()
        user_acc = User(
            full_name=reg.full_name,
            email=reg.email,
            password_hash=hash_password(temp_pw),
            is_active=True,
            must_change_password=True,
        )
        db.add(user_acc)
        db.flush()

    pay.status = "approved"
    pay.verified_by_id = staff.id
    pay.verified_by_name = staff.full_name
    pay.verified_at = now
    reg.status = "confirmed"
    reg.user_id = user_acc.id
    reg.confirmed_at = now
    db.commit()
    db.refresh(pay)

    email_body = (
        f"Hi {reg.full_name},\n\n"
        f"Your payment screenshot (₹{pay.amount_inr}) for {ev.title if ev else 'Vision CSE Event'} has been approved!\n"
        f"Registration ID: {reg.registration_code}\n\n"
        f"Login Email: {reg.email}\n"
        + (f"Password: {temp_pw}\n\n" if temp_pw else "Use your existing account password to log in.\n\n")
        + f"Sign in at {settings.frontend_base_url}/login to view your unique QR code for event attendance.\n"
        + "Please change your password after your first login."
    )
    mode = send_email(
        db,
        recipient_email=reg.email,
        subject=f"Payment Approved — Your Login Details ({reg.registration_code})",
        body_text=email_body,
        email_type="payment_approved_password",
        event_id=pay.event_id,
        contains_secret=bool(temp_pw),
    )

    return PaymentActionResponse(
        message="Payment approved! Confirmation email with login credentials dispatched.",
        payment=_to_payment_out(db, pay),
        email_delivery_mode=mode,
    )


@staff_payments_router.post("/{payment_id}/reject", response_model=PaymentActionResponse)
def reject_payment(
    payment_id: str,
    body: PaymentRejectRequest,
    staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    pay = db.scalar(select(PaymentSubmission).where(PaymentSubmission.id == payment_id))
    if not pay:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment submission not found.")
    if pay.status != "submitted":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Payment submission is already processed.")

    reg = db.scalar(select(Registration).where(Registration.id == pay.registration_id))
    ev = db.scalar(select(Event).where(Event.id == pay.event_id))
    if not reg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Registration not found.")

    pay.status = "rejected"
    pay.rejection_reason = body.reason.strip()
    pay.verified_by_id = staff.id
    pay.verified_by_name = staff.full_name
    pay.verified_at = datetime.now(timezone.utc)
    reg.status = "rejected"
    db.commit()
    db.refresh(pay)

    mode = send_email(
        db,
        recipient_email=reg.email,
        subject=f"Payment Rejected — Re-upload Screenshot ({reg.registration_code})",
        body_text=(
            f"Hi {reg.full_name},\n\n"
            f"Your payment screenshot for {ev.title if ev else 'Vision CSE Event'} could not be approved.\n"
            f"Reason: {pay.rejection_reason}\n\n"
            f"You can re-upload a clear screenshot at {settings.frontend_base_url.rstrip('/')}/status?code={reg.registration_code}&email={reg.email}"
        ),
        email_type="payment_rejected",
        event_id=pay.event_id,
    )

    return PaymentActionResponse(
        message="Payment rejected and notification email queued.",
        payment=_to_payment_out(db, pay),
        email_delivery_mode=mode,
    )
