import time
from collections import defaultdict
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import desc, or_, select
from sqlalchemy.orm import Session

from app.auth.dependencies import AuthenticatedPrincipal, require_admin, require_staff, require_user
from app.core.config import settings
from app.core.database import get_db
from app.models.attendance import AttendanceRecord
from app.models.engagement import EventAnnouncement
from app.models.event import Event
from app.models.registration import EmailLog, Registration
from app.services.mailer import get_mailer_status, send_email

public_contact_router = APIRouter(prefix="/api/v1/public", tags=["Public Contact"])
public_announcements_router = APIRouter(prefix="/api/v1/public/events", tags=["Public Announcements"])
user_announcements_router = APIRouter(prefix="/api/v1/user/announcements", tags=["User Announcements"])
staff_emails_router = APIRouter(prefix="/api/v1/staff", tags=["Staff Emails & Announcements"])
admin_emails_router = APIRouter(prefix="/api/v1/admin", tags=["Admin Emails & Announcements"])

_contact_hits: dict[str, list[float]] = defaultdict(list)
_CONTACT_WINDOW_S = 600.0
_CONTACT_MAX_PER_WINDOW = 5


class PublicContactRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    topic: str = Field(min_length=2, max_length=100)
    message: str = Field(min_length=5, max_length=4000)

AudienceType = Literal["all", "confirmed", "pending", "attended"]


class MailerStatusOut(BaseModel):
    provider: str
    resend_configured: bool
    mail_from: str
    mail_noreply_from: str
    mail_reply_to: str | None
    test_override_active: bool
    test_override_to: str | None
    sent_today_utc: int
    daily_soft_limit: int
    remaining_today: int


class EmailLogOut(BaseModel):
    id: str
    event_id: str | None
    recipient_email: str
    email_type: str
    subject: str
    delivery_mode: str
    error_message: str
    created_at: datetime


class TestEmailRequest(BaseModel):
    recipient_email: EmailStr | None = None
    subject: str = Field(default="Vision CSE Events — Resend Test Email", min_length=1, max_length=160)
    message: str = Field(
        default="This is a test email from Vision CSE Events confirming your mail provider setup is working.",
        min_length=1,
        max_length=2000,
    )


class TestEmailResponse(BaseModel):
    message: str
    delivery_mode: str
    intended_recipient: str
    actual_recipient: str


class BroadcastEmailRequest(BaseModel):
    event_id: str
    audience: AudienceType = "confirmed"
    subject: str = Field(min_length=2, max_length=180)
    message: str = Field(min_length=2, max_length=5000)
    email_type: str = Field(default="event_broadcast", max_length=64)
    force_ignore_limit: bool = False


class BroadcastEmailResponse(BaseModel):
    message: str
    total_targets: int
    sent_count: int
    failed_count: int
    skipped_over_limit: int
    remaining_today: int


class AnnouncementCreate(BaseModel):
    event_id: str
    title: str = Field(min_length=2, max_length=180)
    body: str = Field(min_length=2, max_length=5000)
    audience: AudienceType = "confirmed"
    is_published: bool = True
    send_email_now: bool = False


class AnnouncementOut(BaseModel):
    id: str
    event_id: str
    event_title: str
    title: str
    body: str
    audience: str
    is_published: bool
    emailed_count: int
    created_by_name: str
    created_at: datetime


def _resolve_recipients(db: Session, event_id: str, audience: AudienceType) -> list[Registration]:
    stmt = select(Registration).where(Registration.event_id == event_id, Registration.status != "cancelled")
    if audience == "confirmed":
        stmt = stmt.where(Registration.status == "confirmed")
    elif audience == "pending":
        stmt = stmt.where(Registration.status.in_(("under_review", "rejected")))
    elif audience == "attended":
        attended_ids = select(AttendanceRecord.registration_id).where(AttendanceRecord.event_id == event_id).distinct()
        stmt = stmt.where(Registration.id.in_(attended_ids))
    regs = db.scalars(stmt).all()
    # Deduplicate by lowercased email while preserving order
    seen: set[str] = set()
    unique: list[Registration] = []
    for r in regs:
        key = r.email.strip().lower()
        if key not in seen:
            seen.add(key)
            unique.append(r)
    return unique


def _dispatch_broadcast(
    db: Session,
    *,
    event: Event,
    audience: AudienceType,
    subject: str,
    message: str,
    email_type: str,
    force_ignore_limit: bool = False,
) -> BroadcastEmailResponse:
    targets = _resolve_recipients(db, event.id, audience)
    st = get_mailer_status(db)
    is_real_provider = st["provider"] in ("resend", "smtp")
    max_to_send = len(targets) if (force_ignore_limit or not is_real_provider) else min(len(targets), st["remaining_today"])

    sent = 0
    failed = 0
    skipped = max(0, len(targets) - max_to_send)

    for reg in targets[:max_to_send]:
        mode = send_email(
            db,
            recipient_email=reg.email,
            subject=subject,
            body_text=f"Hi {reg.full_name},\n\n{message}\n\nEvent: {event.title}",
            email_type=email_type,
            event_id=event.id,
        )
        if mode in ("resend", "smtp", "console_dev"):
            sent += 1
        else:
            failed += 1

    updated_status = get_mailer_status(db)
    summary = f"Processed {sent} email(s)"
    if failed:
        summary += f", {failed} failed"
    if skipped:
        summary += f", {skipped} skipped due to daily soft limit ({st['daily_soft_limit']}/day)"
    summary += "."

    return BroadcastEmailResponse(
        message=summary,
        total_targets=len(targets),
        sent_count=sent,
        failed_count=failed,
        skipped_over_limit=skipped,
        remaining_today=updated_status["remaining_today"],
    )


def _to_ann_out(db: Session, row: EventAnnouncement, event_titles: dict[str, str] | None = None) -> AnnouncementOut:
    title = event_titles.get(row.event_id) if event_titles else None
    if title is None:
        ev = db.scalar(select(Event).where(Event.id == row.event_id))
        title = ev.title if ev else "Event"
    return AnnouncementOut(
        id=row.id,
        event_id=row.event_id,
        event_title=title,
        title=row.title,
        body=row.body,
        audience=row.audience,
        is_published=row.is_published,
        emailed_count=row.emailed_count,
        created_by_name=row.created_by_name,
        created_at=row.created_at,
    )


# ==================== EMAIL STATUS, LOGS, TEST & BROADCAST ====================
@staff_emails_router.get("/emails/status", response_model=MailerStatusOut)
def email_status(
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    return get_mailer_status(db)


@staff_emails_router.get("/emails/logs", response_model=list[EmailLogOut])
def list_email_logs(
    event_id: str | None = Query(default=None),
    delivery_mode: str | None = Query(default=None),
    email_type: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    stmt = select(EmailLog).order_by(desc(EmailLog.created_at)).limit(limit)
    if event_id:
        stmt = stmt.where(EmailLog.event_id == event_id)
    if delivery_mode:
        stmt = stmt.where(EmailLog.delivery_mode == delivery_mode)
    if email_type:
        stmt = stmt.where(EmailLog.email_type == email_type)
    rows = db.scalars(stmt).all()
    return [
        EmailLogOut(
            id=r.id,
            event_id=r.event_id,
            recipient_email=r.recipient_email,
            email_type=r.email_type,
            subject=r.subject,
            delivery_mode=r.delivery_mode,
            error_message=r.error_message,
            created_at=r.created_at,
        )
        for r in rows
    ]


@admin_emails_router.post("/emails/test", response_model=TestEmailResponse)
def send_test_email(
    body: TestEmailRequest,
    admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    st = get_mailer_status(db)
    target = str(body.recipient_email) if body.recipient_email else (st["test_override_to"] or st["mail_reply_to"] or admin.email)
    actual = st["test_override_to"] or target

    mode = send_email(
        db,
        recipient_email=target,
        subject=body.subject.strip(),
        body_text=(
            f"Hi,\n\n"
            f"{body.message.strip()}\n\n"
            f"Triggered by: {admin.full_name} ({admin.email})\n"
            f"Provider: {st['provider']}"
        ),
        email_type="test_email",
    )
    msg = (
        f"Test email dispatched via {mode}!"
        if mode in ("resend", "smtp")
        else ("Logged to dev console (no Resend API key configured yet)." if mode == "console_dev" else "Test email failed — check email logs for details.")
    )
    return TestEmailResponse(
        message=msg,
        delivery_mode=mode,
        intended_recipient=target,
        actual_recipient=actual,
    )


@admin_emails_router.post("/emails/broadcast", response_model=BroadcastEmailResponse)
def broadcast_event_email(
    body: BroadcastEmailRequest,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    ev = db.scalar(select(Event).where(Event.id == body.event_id))
    if not ev:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    return _dispatch_broadcast(
        db,
        event=ev,
        audience=body.audience,
        subject=body.subject.strip(),
        message=body.message.strip(),
        email_type=body.email_type.strip() or "event_broadcast",
        force_ignore_limit=body.force_ignore_limit,
    )


# ==================== EVENT ANNOUNCEMENTS ====================
@public_announcements_router.get("/{event_id}/announcements", response_model=list[AnnouncementOut])
def public_event_announcements(event_id: str, db: Session = Depends(get_db)):
    ev = db.scalar(select(Event).where(Event.id == event_id, Event.is_published.is_(True)))
    if not ev:
        return []
    rows = db.scalars(
        select(EventAnnouncement)
        .where(EventAnnouncement.event_id == event_id, EventAnnouncement.is_published.is_(True))
        .order_by(desc(EventAnnouncement.created_at))
    ).all()
    return [_to_ann_out(db, r, {ev.id: ev.title}) for r in rows]


@user_announcements_router.get("", response_model=list[AnnouncementOut])
def user_announcements(
    user: AuthenticatedPrincipal = Depends(require_user),
    db: Session = Depends(get_db),
):
    event_ids = list(
        db.scalars(
            select(Registration.event_id).where(
                or_(Registration.user_id == user.id, Registration.email == user.email.lower()),
                Registration.status == "confirmed",
            )
        ).all()
    )
    if not event_ids:
        return []
    events = db.scalars(select(Event).where(Event.id.in_(event_ids))).all()
    title_map = {e.id: e.title for e in events}
    rows = db.scalars(
        select(EventAnnouncement)
        .where(EventAnnouncement.event_id.in_(event_ids), EventAnnouncement.is_published.is_(True))
        .order_by(desc(EventAnnouncement.created_at))
    ).all()
    return [_to_ann_out(db, r, title_map) for r in rows]


@staff_emails_router.get("/announcements", response_model=list[AnnouncementOut])
def staff_list_announcements(
    event_id: str | None = Query(default=None),
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    stmt = select(EventAnnouncement).order_by(desc(EventAnnouncement.created_at))
    if event_id:
        stmt = stmt.where(EventAnnouncement.event_id == event_id)
    rows = db.scalars(stmt).all()
    ev_titles = {e.id: e.title for e in db.scalars(select(Event)).all()}
    return [_to_ann_out(db, r, ev_titles) for r in rows]


@staff_emails_router.post("/announcements", response_model=AnnouncementOut, status_code=status.HTTP_201_CREATED)
def staff_create_announcement(
    body: AnnouncementCreate,
    staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    ev = db.scalar(select(Event).where(Event.id == body.event_id))
    if not ev:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    if body.send_email_now and staff.role not in ("admin", "superadmin"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins can send email broadcasts.")

    row = EventAnnouncement(
        event_id=ev.id,
        title=body.title.strip(),
        body=body.body.strip(),
        audience=body.audience,
        is_published=body.is_published,
        created_by_id=staff.id,
        created_by_name=staff.full_name,
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    if body.send_email_now:
        res = _dispatch_broadcast(
            db,
            event=ev,
            audience=body.audience,
            subject=f"[{ev.title}] {row.title}",
            message=row.body,
            email_type="announcement",
        )
        row.emailed_count = res.sent_count
        db.commit()
        db.refresh(row)

    return _to_ann_out(db, row, {ev.id: ev.title})


@admin_emails_router.delete("/announcements/{announcement_id}")
def admin_delete_announcement(
    announcement_id: str,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.scalar(select(EventAnnouncement).where(EventAnnouncement.id == announcement_id))
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found.")
    db.delete(row)
    db.commit()
    return {"message": "Announcement deleted."}


@public_contact_router.post("/contact")
def public_submit_contact(
    body: PublicContactRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    ip = (
        request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        or (request.client.host if request.client else "unknown")
    )
    now = time.monotonic()
    recent = [t for t in _contact_hits[ip] if now - t < _CONTACT_WINDOW_S]
    if len(recent) >= _CONTACT_MAX_PER_WINDOW:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many messages sent recently. Please wait a few minutes and try again.",
        )
    recent.append(now)
    _contact_hits[ip] = recent

    inbox = settings.mail_reply_to.strip() or "event@visioncse.in"
    sender_name = body.name.strip()
    sender_email = str(body.email).strip().lower()
    topic = body.topic.strip()
    msg = body.message.strip()

    mode = send_email(
        db,
        recipient_email=inbox,
        subject=f"[Contact] {topic} — {sender_name}",
        body_text=(
            f"New message from Vision CSE website contact form:\n\n"
            f"Name:  {sender_name}\n"
            f"Email: {sender_email}\n"
            f"Topic: {topic}\n\n"
            f"Message:\n{msg}\n\n"
            "Hit Reply to respond directly to the sender."
        ),
        email_type="contact_inquiry",
        reply_to=sender_email,
    )
    if mode == "failed":
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Could not deliver your message right now. Please email {inbox} directly.",
        )
    return {"message": f"Message sent! We received your inquiry and will reply to {sender_email}.", "delivery_mode": mode}
