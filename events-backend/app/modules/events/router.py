import re
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.auth.dependencies import AuthenticatedPrincipal, require_admin
from app.core.database import get_db
from app.models.event import Event
from app.services.event_lifecycle import (
    get_effective_status,
    get_registration_gate,
    is_event_completed,
    is_event_started,
)
from app.schemas.event import (
    CustomFieldSchema,
    EventCreateRequest,
    EventOut,
    EventUpdateRequest,
    PublicEventCardOut,
    PublicEventsResponse,
)

UPLOAD_DIR = Path(__file__).resolve().parents[3] / "uploads" / "events"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB
SAFE_NAME_RE = re.compile(r"^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$")


def _media_url(filename: str | None) -> str | None:
    return f"/api/v1/public/media/{filename}" if filename else None


def _to_event_out(e: Event) -> EventOut:
    completed = is_event_completed(e)
    started = is_event_started(e)
    reg_open, reg_msg = get_registration_gate(e)
    return EventOut(
        id=e.id,
        title=e.title,
        summary=e.summary,
        description=e.description,
        banner_url=_media_url(e.banner_filename),
        venue=e.venue,
        event_date=e.event_date,
        event_time=e.event_time,
        reg_open_at=e.reg_open_at,
        reg_close_at=e.reg_close_at,
        max_capacity=e.max_capacity,
        is_paid=e.is_paid,
        fee_inr=e.fee_inr,
        team_registration_enabled=bool(getattr(e, "team_registration_enabled", False)),
        team_fee_inr=int(getattr(e, "team_fee_inr", 0) or 0),
        free_for_manit=bool(getattr(e, "free_for_manit", True)),
        manit_register_path=f"/events/{e.id}/register/manit",
        registration_mode=e.registration_mode,
        max_team_size=e.max_team_size,
        upi_id=e.upi_id,
        upi_qr_url=_media_url(e.upi_qr_filename),
        coordinators=list(e.coordinators or []),
        custom_fields=[CustomFieldSchema.model_validate(f) for f in (e.custom_fields or [])],
        status=get_effective_status(e),
        is_active=e.is_active and not completed,
        is_published=e.is_published,
        is_archived=completed,
        registrations_enabled=e.registrations_enabled and not completed,
        allow_cancellation=e.allow_cancellation,
        allow_payment_resubmit=e.allow_payment_resubmit,
        feedback_enabled=bool(getattr(e, "feedback_enabled", False)),
        is_completed=completed,
        is_started=started,
        is_reg_open=reg_open,
        reg_status_message=reg_msg,
        created_at=e.created_at,
        updated_at=e.updated_at,
    )


def _to_public_card(e: Event) -> PublicEventCardOut:
    completed = is_event_completed(e)
    started = is_event_started(e)
    reg_open, reg_msg = get_registration_gate(e)
    return PublicEventCardOut(
        id=e.id,
        title=e.title,
        summary=e.summary,
        banner_url=_media_url(e.banner_filename),
        venue=e.venue,
        event_date=e.event_date,
        event_time=e.event_time,
        is_paid=e.is_paid,
        fee_inr=e.fee_inr,
        team_registration_enabled=bool(getattr(e, "team_registration_enabled", False)),
        team_fee_inr=int(getattr(e, "team_fee_inr", 0) or 0),
        free_for_manit=bool(getattr(e, "free_for_manit", True)),
        manit_register_path=f"/events/{e.id}/register/manit",
        registration_mode=e.registration_mode,
        max_team_size=e.max_team_size,
        status=get_effective_status(e),
        is_active=e.is_active and not completed,
        is_archived=completed,
        reg_open_at=e.reg_open_at,
        reg_close_at=e.reg_close_at,
        feedback_enabled=bool(getattr(e, "feedback_enabled", False)),
        is_completed=completed,
        is_started=started,
        is_reg_open=reg_open,
        reg_status_message=reg_msg,
    )


def _deactivate_other_events(db: Session, keep_event_id: str | None = None) -> None:
    stmt = update(Event).where(Event.is_active.is_(True))
    if keep_event_id:
        stmt = stmt.where(Event.id != keep_event_id)
    db.execute(stmt.values(is_active=False))


def _save_image_upload(upload: UploadFile, prefix: str) -> str:
    ext = Path(upload.filename or "").suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only PNG, JPG, JPEG, or WEBP images are allowed.",
        )
    content = upload.file.read(MAX_IMAGE_BYTES + 1)
    if len(content) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty.")
    if len(content) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Image must be 5 MB or smaller.")
    filename = f"{prefix}_{uuid.uuid4().hex}{ext}"
    (UPLOAD_DIR / filename).write_bytes(content)
    return filename


def _delete_file_quietly(filename: str | None) -> None:
    if filename and SAFE_NAME_RE.match(filename):
        path = UPLOAD_DIR / filename
        if path.exists():
            path.unlink(missing_ok=True)


# ==================== PUBLIC EVENTS (/api/v1/public) ====================
public_router = APIRouter(prefix="/api/v1/public", tags=["Public Events"])


@public_router.get("/events", response_model=PublicEventsResponse)
def list_public_events(db: Session = Depends(get_db)):
    rows = db.scalars(
        select(Event).where(Event.is_published.is_(True)).order_by(Event.is_active.desc(), Event.created_at.desc())
    ).all()
    upcoming = [_to_public_card(e) for e in rows if not is_event_completed(e)]
    past = [_to_public_card(e) for e in rows if is_event_completed(e)]
    return PublicEventsResponse(upcoming=upcoming, past=past)


@public_router.get("/events/active", response_model=EventOut)
def get_public_active_event(db: Session = Depends(get_db)):
    rows = db.scalars(
        select(Event)
        .where(Event.is_published.is_(True), Event.is_archived.is_(False))
        .order_by(Event.is_active.desc(), Event.created_at.desc())
    ).all()
    event = next((e for e in rows if not is_event_completed(e)), None)
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No active event found.")
    return _to_event_out(event)


@public_router.get("/events/{event_id}", response_model=EventOut)
def get_public_event_detail(event_id: str, db: Session = Depends(get_db)):
    event = db.scalar(select(Event).where(Event.id == event_id, Event.is_published.is_(True)))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    return _to_event_out(event)


@public_router.get("/media/{filename}")
def get_event_media(filename: str):
    if not SAFE_NAME_RE.match(filename):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid media filename.")
    path = (UPLOAD_DIR / filename).resolve()
    if path.parent != UPLOAD_DIR.resolve() or not path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media file not found.")
    return FileResponse(path)


# ==================== ADMIN EVENTS (/api/v1/admin/events) — ADMIN ONLY ====================
admin_events_router = APIRouter(prefix="/api/v1/admin/events", tags=["Admin Events"])


@admin_events_router.get("", response_model=list[EventOut])
def admin_list_events(_admin: AuthenticatedPrincipal = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.scalars(select(Event).order_by(Event.is_active.desc(), Event.created_at.desc())).all()
    return [_to_event_out(e) for e in rows]


@admin_events_router.get("/{event_id}", response_model=EventOut)
def admin_get_event(event_id: str, _admin: AuthenticatedPrincipal = Depends(require_admin), db: Session = Depends(get_db)):
    event = db.scalar(select(Event).where(Event.id == event_id))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    return _to_event_out(event)


@admin_events_router.post("", response_model=EventOut, status_code=status.HTTP_201_CREATED)
def admin_create_event(
    body: EventCreateRequest,
    admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if body.is_active:
        _deactivate_other_events(db)

    is_archived = body.status == "archived"
    event = Event(
        title=body.title.strip(),
        summary=body.summary.strip(),
        description=body.description.strip(),
        venue=body.venue.strip(),
        event_date=body.event_date.strip(),
        event_time=body.event_time.strip(),
        reg_open_at=body.reg_open_at.strip(),
        reg_close_at=body.reg_close_at.strip(),
        max_capacity=body.max_capacity,
        is_paid=body.is_paid,
        fee_inr=body.fee_inr if body.is_paid else 0,
        team_registration_enabled=body.team_registration_enabled,
        team_fee_inr=body.team_fee_inr if (body.is_paid and body.team_registration_enabled) else 0,
        free_for_manit=body.free_for_manit,
        registration_mode=body.registration_mode,
        max_team_size=max(2, body.max_team_size) if body.team_registration_enabled else (body.max_team_size if body.registration_mode == "team" else 1),
        upi_id=body.upi_id.strip(),
        coordinators=[c.strip() for c in body.coordinators if c.strip()],
        custom_fields=[f.model_dump() for f in body.custom_fields],
        status=body.status,
        is_active=False if is_archived else body.is_active,
        is_published=body.is_published,
        is_archived=is_archived,
        registrations_enabled=False if is_archived else body.registrations_enabled,
        allow_cancellation=body.allow_cancellation,
        allow_payment_resubmit=body.allow_payment_resubmit,
        feedback_enabled=body.feedback_enabled,
        created_by=admin.id,
    )
    db.add(event)
    db.commit()
    db.refresh(event)
    return _to_event_out(event)


@admin_events_router.patch("/{event_id}", response_model=EventOut)
def admin_update_event(
    event_id: str,
    body: EventUpdateRequest,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")

    patch = body.model_dump(exclude_unset=True)
    if patch.get("is_active") is True:
        _deactivate_other_events(db, keep_event_id=event.id)
        patch["is_archived"] = False

    if "coordinators" in patch and patch["coordinators"] is not None:
        patch["coordinators"] = [c.strip() for c in patch["coordinators"] if c.strip()]
    if "custom_fields" in patch and patch["custom_fields"] is not None:
        patch["custom_fields"] = [f.model_dump() if hasattr(f, "model_dump") else f for f in patch["custom_fields"]]

    for key, value in patch.items():
        setattr(event, key, value)

    if not event.is_paid:
        event.fee_inr = 0
        event.team_fee_inr = 0
    if event.team_registration_enabled:
        if event.max_team_size < 2:
            event.max_team_size = 3
    else:
        event.team_fee_inr = 0
        if event.registration_mode == "individual":
            event.max_team_size = 1
    if event.status == "archived":
        event.is_archived = True
        event.is_active = False
        event.registrations_enabled = False

    db.commit()
    db.refresh(event)
    return _to_event_out(event)


@admin_events_router.post("/{event_id}/activate", response_model=EventOut)
def admin_activate_event(
    event_id: str,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    _deactivate_other_events(db, keep_event_id=event.id)
    event.is_active = True
    event.is_archived = False
    event.is_published = True
    if event.status == "archived":
        event.status = "open"
    db.commit()
    db.refresh(event)
    return _to_event_out(event)


@admin_events_router.post("/{event_id}/archive", response_model=EventOut)
def admin_archive_event(
    event_id: str,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    event.is_active = False
    event.is_archived = True
    event.status = "archived"
    event.registrations_enabled = False
    db.commit()
    db.refresh(event)
    return _to_event_out(event)


@admin_events_router.post("/{event_id}/banner", response_model=EventOut)
def admin_upload_banner(
    event_id: str,
    file: UploadFile = File(...),
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    new_name = _save_image_upload(file, "banner")
    old_name = event.banner_filename
    event.banner_filename = new_name
    db.commit()
    db.refresh(event)
    _delete_file_quietly(old_name)
    return _to_event_out(event)


@admin_events_router.post("/{event_id}/upi-qr", response_model=EventOut)
def admin_upload_upi_qr(
    event_id: str,
    file: UploadFile = File(...),
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    new_name = _save_image_upload(file, "upiqr")
    old_name = event.upi_qr_filename
    event.upi_qr_filename = new_name
    db.commit()
    db.refresh(event)
    _delete_file_quietly(old_name)
    return _to_event_out(event)


@admin_events_router.delete("/{event_id}")
def admin_delete_event(
    event_id: str,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    banner, qr = event.banner_filename, event.upi_qr_filename
    db.delete(event)
    db.commit()
    _delete_file_quietly(banner)
    _delete_file_quietly(qr)
    return {"message": "Event deleted.", "id": event_id}
