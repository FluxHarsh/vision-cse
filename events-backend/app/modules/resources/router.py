import re
import uuid
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.dependencies import AuthenticatedPrincipal, require_staff, require_user
from app.core.config import settings
from app.core.database import get_db
from app.models.event import Event
from app.models.registration import Registration
from app.models.resource import EventResource
from app.schemas.resource import ResourceLinkCreateRequest, ResourceOut
from app.services.mailer import send_email

RESOURCE_DIR = Path(__file__).resolve().parents[3] / "uploads" / "private_resources"
RESOURCE_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_RESOURCE_EXTS = {
    ".pdf", ".ppt", ".pptx", ".doc", ".docx", ".xls", ".xlsx",
    ".txt", ".md", ".csv", ".zip", ".py", ".ipynb", ".js", ".ts", ".json",
    ".png", ".jpg", ".jpeg", ".webp",
}
MAX_RESOURCE_BYTES = 25 * 1024 * 1024  # 25 MB
SAFE_RES_NAME_RE = re.compile(r"^[a-zA-Z0-9_-]+\.[a-z0-9]+$")


def _is_available_now(r: EventResource) -> bool:
    today = date.today().isoformat()
    if r.available_from and today < r.available_from:
        return False
    if r.available_until and today > r.available_until:
        return False
    return True


def _validate_http_url(raw_url: str) -> str:
    clean = raw_url.strip()
    parsed = urlparse(clean)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="External URL must start with http:// or https://",
        )
    return clean


def _to_out(db: Session, r: EventResource, *, prefix: str, accessible: bool = True) -> ResourceOut:
    ev = db.scalar(select(Event).where(Event.id == r.event_id))
    download_url = f"{prefix}/{r.id}/download" if (r.resource_kind == "file" and accessible) else None
    ext_url = r.external_url if (r.resource_kind == "link" and accessible) else None
    return ResourceOut(
        id=r.id,
        event_id=r.event_id,
        event_title=ev.title if ev else "Event",
        title=r.title,
        description=r.description,
        category=r.category,
        resource_kind=r.resource_kind,
        original_filename=r.original_filename,
        file_size_bytes=r.file_size_bytes,
        external_url=ext_url,
        download_url=download_url,
        confirmed_only=r.confirmed_only,
        available_from=r.available_from,
        available_until=r.available_until,
        is_available_now=_is_available_now(r),
        accessible=accessible,
        created_by_name=r.created_by_name,
        created_at=r.created_at,
    )


def _notify_confirmed(db: Session, event_id: str, title: str) -> None:
    ev = db.scalar(select(Event).where(Event.id == event_id))
    regs = db.scalars(
        select(Registration).where(Registration.event_id == event_id, Registration.status == "confirmed")
    ).all()
    for reg in regs:
        send_email(
            db,
            recipient_email=reg.email,
            subject=f"New Resource Available — {ev.title if ev else 'Event'}",
            body_text=(
                f"Hi {reg.full_name},\n\n"
                f"A new resource '{title}' is now available for {ev.title if ev else 'your event'}.\n"
                f"Sign in at {settings.frontend_base_url}/login to access it."
            ),
            email_type="resource_available",
            event_id=event_id,
        )


def _stream_file(r: EventResource) -> FileResponse:
    if r.resource_kind != "file" or not r.stored_filename or not SAFE_RES_NAME_RE.match(r.stored_filename):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource file not found.")
    path = (RESOURCE_DIR / r.stored_filename).resolve()
    if path.parent != RESOURCE_DIR.resolve() or not path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File missing from storage.")
    return FileResponse(path, filename=r.original_filename or r.stored_filename)


# ==================== STAFF RESOURCES (ADMIN & MODERATOR) ====================
staff_resources_router = APIRouter(prefix="/api/v1/staff/resources", tags=["Staff Resources"])


@staff_resources_router.get("", response_model=list[ResourceOut])
def staff_list_resources(
    event_id: str | None = Query(default=None),
    category: str | None = Query(default=None),
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    stmt = select(EventResource).order_by(EventResource.created_at.desc())
    if event_id:
        stmt = stmt.where(EventResource.event_id == event_id)
    if category and category != "all":
        stmt = stmt.where(EventResource.category == category)
    rows = db.scalars(stmt).all()
    return [_to_out(db, r, prefix="/api/v1/staff/resources", accessible=True) for r in rows]


@staff_resources_router.post("/link", response_model=ResourceOut, status_code=status.HTTP_201_CREATED)
def staff_create_link_resource(
    body: ResourceLinkCreateRequest,
    staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    if not db.scalar(select(Event).where(Event.id == body.event_id)):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    clean_url = _validate_http_url(body.external_url)

    res = EventResource(
        event_id=body.event_id,
        title=body.title.strip(),
        description=body.description.strip(),
        category=body.category.strip() or "External Link",
        resource_kind="link",
        external_url=clean_url,
        confirmed_only=body.confirmed_only,
        available_from=body.available_from.strip(),
        available_until=body.available_until.strip(),
        created_by_id=staff.id,
        created_by_name=staff.full_name,
    )
    db.add(res)
    db.commit()
    db.refresh(res)
    if body.notify_confirmed:
        _notify_confirmed(db, res.event_id, res.title)
    return _to_out(db, res, prefix="/api/v1/staff/resources", accessible=True)


@staff_resources_router.post("/upload", response_model=ResourceOut, status_code=status.HTTP_201_CREATED)
def staff_upload_file_resource(
    event_id: str = Form(...),
    title: str = Form(...),
    description: str = Form(""),
    category: str = Form("Documents"),
    confirmed_only: bool = Form(True),
    available_from: str = Form(""),
    available_until: str = Form(""),
    notify_confirmed: bool = Form(False),
    file: UploadFile = File(...),
    staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    if not db.scalar(select(Event).where(Event.id == event_id)):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")

    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED_RESOURCE_EXTS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type '{ext}'. Allowed: PDF, PPT/PPTX, DOC/DOCX, ZIP, PY, IPYNB, TXT, images.",
        )

    content = file.file.read(MAX_RESOURCE_BYTES + 1)
    if len(content) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty.")
    if len(content) > MAX_RESOURCE_BYTES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File must be 25 MB or smaller.")

    stored = f"res_{uuid.uuid4().hex}{ext}"
    (RESOURCE_DIR / stored).write_bytes(content)

    res = EventResource(
        event_id=event_id,
        title=title.strip(),
        description=description.strip(),
        category=category.strip() or "Documents",
        resource_kind="file",
        stored_filename=stored,
        original_filename=(file.filename or stored)[:200],
        file_size_bytes=len(content),
        confirmed_only=confirmed_only,
        available_from=available_from.strip(),
        available_until=available_until.strip(),
        created_by_id=staff.id,
        created_by_name=staff.full_name,
    )
    db.add(res)
    db.commit()
    db.refresh(res)
    if notify_confirmed:
        _notify_confirmed(db, res.event_id, res.title)
    return _to_out(db, res, prefix="/api/v1/staff/resources", accessible=True)


@staff_resources_router.get("/{resource_id}/download")
def staff_download_resource(
    resource_id: str,
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    r = db.scalar(select(EventResource).where(EventResource.id == resource_id))
    if not r:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found.")
    return _stream_file(r)


@staff_resources_router.delete("/{resource_id}")
def staff_delete_resource(
    resource_id: str,
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    r = db.scalar(select(EventResource).where(EventResource.id == resource_id))
    if not r:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found.")
    stored = r.stored_filename
    db.delete(r)
    db.commit()
    if stored and SAFE_RES_NAME_RE.match(stored):
        p = (RESOURCE_DIR / stored).resolve()
        if p.parent == RESOURCE_DIR.resolve() and p.exists():
            p.unlink(missing_ok=True)
    return {"message": "Resource deleted.", "id": resource_id}


# ==================== USER RESOURCES (GATED BY CONFIRMATION & WINDOW) ====================
user_resources_router = APIRouter(prefix="/api/v1/user/resources", tags=["User Resources"])


@user_resources_router.get("", response_model=list[ResourceOut])
def user_list_resources(
    user: AuthenticatedPrincipal = Depends(require_user),
    db: Session = Depends(get_db),
):
    regs = db.scalars(select(Registration).where(Registration.email == user.email.lower())).all()
    if not regs:
        return []
    event_ids = list({r.event_id for r in regs})
    confirmed_event_ids = {r.event_id for r in regs if r.status == "confirmed"}

    rows = db.scalars(
        select(EventResource)
        .where(EventResource.event_id.in_(event_ids))
        .order_by(EventResource.created_at.desc())
    ).all()
    out: list[ResourceOut] = []
    for r in rows:
        avail = _is_available_now(r)
        eligible = (not r.confirmed_only) or (r.event_id in confirmed_event_ids)
        out.append(_to_out(db, r, prefix="/api/v1/user/resources", accessible=(avail and eligible)))
    return out


@user_resources_router.get("/{resource_id}/download")
def user_download_resource(
    resource_id: str,
    user: AuthenticatedPrincipal = Depends(require_user),
    db: Session = Depends(get_db),
):
    r = db.scalar(select(EventResource).where(EventResource.id == resource_id))
    if not r:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found.")
    if not _is_available_now(r):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This resource is outside its availability window.")
    if r.confirmed_only:
        confirmed = db.scalar(
            select(Registration).where(
                Registration.event_id == r.event_id,
                Registration.email == user.email.lower(),
                Registration.status == "confirmed",
            )
        )
        if not confirmed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This resource is restricted to confirmed participants.",
            )
    return _stream_file(r)


# ==================== PUBLIC NON-RESTRICTED RESOURCES ====================
public_resources_router = APIRouter(prefix="/api/v1/public/events", tags=["Public Resources"])


@public_resources_router.get("/{event_id}/resources", response_model=list[ResourceOut])
def public_list_event_resources(event_id: str, db: Session = Depends(get_db)):
    rows = db.scalars(
        select(EventResource)
        .where(EventResource.event_id == event_id, EventResource.confirmed_only.is_(False))
        .order_by(EventResource.created_at.desc())
    ).all()
    return [
        _to_out(db, r, prefix="/api/v1/public/resources", accessible=True)
        for r in rows
        if _is_available_now(r)
    ]


public_resource_dl_router = APIRouter(prefix="/api/v1/public/resources", tags=["Public Resources"])


@public_resource_dl_router.get("/{resource_id}/download")
def public_download_open_resource(resource_id: str, db: Session = Depends(get_db)):
    r = db.scalar(select(EventResource).where(EventResource.id == resource_id))
    if not r:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found.")
    if r.confirmed_only:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Login as a confirmed participant to download.")
    if not _is_available_now(r):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Resource is not currently available.")
    return _stream_file(r)
