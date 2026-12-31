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
    RegistrationTierOut,
)
from app.services.pricing import (
    default_tier_label,
    get_effective_tiers,
    media_url as _pricing_media_url,
    normalize_tier_key,
)

UPLOAD_DIR = Path(__file__).resolve().parents[3] / "uploads" / "events"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB
SAFE_NAME_RE = re.compile(r"^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$")


def _media_url(filename: str | None) -> str | None:
    return f"/api/v1/public/media/{filename}" if filename else None


def _serialize_tiers(event: Event) -> list[RegistrationTierOut]:
    return [
        RegistrationTierOut(
            key=t["key"],
            label=t["label"],
            team_size=t["team_size"],
            fee_inr=t["fee_inr"],
            upi_id=(t.get("upi_id") or event.upi_id or "").strip(),
            qr_url=_pricing_media_url(t.get("qr_filename") or event.upi_qr_filename),
        )
        for t in get_effective_tiers(event)
    ]


def _normalize_incoming_tiers(
    incoming: list,
    existing_tiers: list[dict],
    is_paid: bool,
) -> list[dict]:
    existing_by_key = {str(t.get("key") or ""): t for t in existing_tiers if isinstance(t, dict)}
    existing_by_size = {int(t.get("team_size") or 0): t for t in existing_tiers if isinstance(t, dict)}
    seen_sizes: set[int] = set()
    normalized: list[dict] = []
    for raw in incoming:
        data = raw.model_dump() if hasattr(raw, "model_dump") else dict(raw)
        size = max(1, min(20, int(data.get("team_size") or 1)))
        if size in seen_sizes:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Duplicate team size tier ({size}). Each tier must have a unique team size.",
            )
        seen_sizes.add(size)
        key = normalize_tier_key(size)
        prev = existing_by_key.get(key) or existing_by_size.get(size)
        label = str(data.get("label") or "").strip() or default_tier_label(size)
        fee = max(0, int(data.get("fee_inr") or 0)) if is_paid else 0
        upi_val = str(data.get("upi_id") if data.get("upi_id") is not None else (prev.get("upi_id") if prev else "")).strip()[:120]
        normalized.append(
            {
                "key": key,
                "label": label[:80],
                "team_size": size,
                "fee_inr": fee,
                "upi_id": upi_val,
                "qr_filename": prev.get("qr_filename") if prev else None,
            }
        )
    normalized.sort(key=lambda t: t["team_size"])
    return normalized


def _sync_legacy_fields_from_tiers(event: Event) -> None:
    tiers = list(event.registration_tiers or [])
    if not tiers:
        return
    single = next((t for t in tiers if int(t["team_size"]) == 1), None)
    team_tiers = [t for t in tiers if int(t["team_size"]) >= 2]
    event.fee_inr = int(single["fee_inr"]) if (event.is_paid and single) else (int(tiers[0]["fee_inr"]) if event.is_paid else 0)
    if team_tiers:
        event.team_registration_enabled = True
        event.team_fee_inr = int(team_tiers[0]["fee_inr"]) if event.is_paid else 0
        event.max_team_size = max(int(t["team_size"]) for t in team_tiers)
        event.registration_mode = "team"
    else:
        event.team_registration_enabled = False
        event.team_fee_inr = 0
        event.max_team_size = 1
        event.registration_mode = "individual"


def _to_event_out(e: Event, *, public: bool = False) -> EventOut:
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
        reg_close_at="" if public else e.reg_close_at,
        max_capacity=0 if public else e.max_capacity,
        manit_capacity=0 if public else int(getattr(e, "manit_capacity", 0) or 0),
        outside_capacity=0 if public else int(getattr(e, "outside_capacity", 0) or 0),
        is_paid=e.is_paid,
        fee_inr=e.fee_inr,
        team_registration_enabled=bool(getattr(e, "team_registration_enabled", False)),
        team_fee_inr=int(getattr(e, "team_fee_inr", 0) or 0),
        free_for_manit=bool(getattr(e, "free_for_manit", True)),
        manit_is_paid=False if public else bool(getattr(e, "manit_is_paid", False)),
        manit_fee_inr=0 if public else int(getattr(e, "manit_fee_inr", 0) or 0),
        manit_upi_id="" if public else str(getattr(e, "manit_upi_id", "") or ""),
        manit_upi_qr_url=None if public else _media_url(getattr(e, "manit_upi_qr_filename", None)),
        manit_register_path=f"/events/{e.id}/register/manit",
        registration_mode=e.registration_mode,
        max_team_size=e.max_team_size,
        registration_tiers=_serialize_tiers(e),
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
        manit_is_paid=False,
        manit_fee_inr=0,
        manit_upi_id="",
        manit_upi_qr_url=None,
        manit_register_path=f"/events/{e.id}/register/manit",
        registration_mode=e.registration_mode,
        max_team_size=e.max_team_size,
        registration_tiers=_serialize_tiers(e),
        status=get_effective_status(e),
        is_active=e.is_active and not completed,
        is_archived=completed,
        reg_open_at=e.reg_open_at,
        reg_close_at="",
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
    return _to_event_out(event, public=True)


@public_router.get("/events/{event_id}", response_model=EventOut)
def get_public_event_detail(event_id: str, db: Session = Depends(get_db)):
    event = db.scalar(select(Event).where(Event.id == event_id, Event.is_published.is_(True)))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    return _to_event_out(event, public=True)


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
    normalized_tiers = (
        _normalize_incoming_tiers(body.registration_tiers, [], body.is_paid)
        if body.registration_tiers
        else []
    )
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
        manit_capacity=body.manit_capacity,
        outside_capacity=body.outside_capacity,
        is_paid=body.is_paid,
        fee_inr=body.fee_inr if body.is_paid else 0,
        team_registration_enabled=body.team_registration_enabled,
        team_fee_inr=body.team_fee_inr if (body.is_paid and body.team_registration_enabled) else 0,
        free_for_manit=body.free_for_manit,
        manit_is_paid=body.manit_is_paid,
        manit_fee_inr=body.manit_fee_inr if body.manit_is_paid else 0,
        manit_upi_id=body.manit_upi_id.strip(),
        registration_mode=body.registration_mode,
        max_team_size=max(2, body.max_team_size) if body.team_registration_enabled else (body.max_team_size if body.registration_mode == "team" else 1),
        registration_tiers=normalized_tiers,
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
    if normalized_tiers:
        _sync_legacy_fields_from_tiers(event)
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

    raw_tiers_patch = patch.pop("registration_tiers", None)
    for key, value in patch.items():
        setattr(event, key, value)

    if raw_tiers_patch is not None:
        event.registration_tiers = _normalize_incoming_tiers(
            raw_tiers_patch,
            list(event.registration_tiers or []),
            bool(event.is_paid),
        )
        _sync_legacy_fields_from_tiers(event)

    if not event.manit_is_paid:
        event.manit_fee_inr = 0
    if not event.is_paid:
        event.fee_inr = 0
        event.team_fee_inr = 0
        if event.registration_tiers:
            event.registration_tiers = [{**t, "fee_inr": 0} for t in event.registration_tiers]
    elif not event.registration_tiers:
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


@admin_events_router.post("/{event_id}/manit-upi-qr", response_model=EventOut)
def admin_upload_manit_upi_qr(
    event_id: str,
    file: UploadFile = File(...),
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    new_name = _save_image_upload(file, "manitqr")
    old_name = event.manit_upi_qr_filename
    event.manit_upi_qr_filename = new_name
    db.commit()
    db.refresh(event)
    _delete_file_quietly(old_name)
    return _to_event_out(event)


@admin_events_router.post("/{event_id}/tiers/{tier_key}/upi-qr", response_model=EventOut)
def admin_upload_tier_upi_qr(
    event_id: str,
    tier_key: str,
    file: UploadFile = File(...),
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    tiers = [dict(t) for t in get_effective_tiers(event)]
    idx = next((i for i, t in enumerate(tiers) if t["key"] == tier_key), None)
    if idx is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Tier '{tier_key}' not found on this event.")
    new_name = _save_image_upload(file, "tierqr")
    old_name = tiers[idx].get("qr_filename")
    tiers[idx]["qr_filename"] = new_name
    event.registration_tiers = tiers
    _sync_legacy_fields_from_tiers(event)
    db.commit()
    db.refresh(event)
    if old_name and old_name != event.upi_qr_filename:
        _delete_file_quietly(old_name)
    return _to_event_out(event)


@admin_events_router.delete("/{event_id}/tiers/{tier_key}/upi-qr", response_model=EventOut)
def admin_delete_tier_upi_qr(
    event_id: str,
    tier_key: str,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    tiers = [dict(t) for t in get_effective_tiers(event)]
    idx = next((i for i, t in enumerate(tiers) if t["key"] == tier_key), None)
    if idx is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Tier '{tier_key}' not found on this event.")
    old_name = tiers[idx].get("qr_filename")
    tiers[idx]["qr_filename"] = None
    event.registration_tiers = tiers
    db.commit()
    db.refresh(event)
    if old_name and old_name != event.upi_qr_filename:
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
    tier_qrs = [t.get("qr_filename") for t in (event.registration_tiers or []) if isinstance(t, dict) and t.get("qr_filename")]
    db.delete(event)
    db.commit()
    _delete_file_quietly(banner)
    _delete_file_quietly(qr)
    for tq in tier_qrs:
        _delete_file_quietly(tq)
    return {"message": "Event deleted.", "id": event_id}
