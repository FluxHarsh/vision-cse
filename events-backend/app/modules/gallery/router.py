import re
import uuid
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.dependencies import AuthenticatedPrincipal, require_staff
from app.core.database import get_db
from app.models.engagement import GalleryItem
from app.models.event import Event
from app.schemas.engagement import GalleryItemOut, GalleryLinkCreateRequest, GalleryUpdateRequest

GALLERY_DIR = Path(__file__).resolve().parents[3] / "uploads" / "gallery"
GALLERY_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_PHOTO_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
ALLOWED_VIDEO_EXTS = {".mp4", ".webm"}
MAX_PHOTO_BYTES = 10 * 1024 * 1024
MAX_VIDEO_BYTES = 50 * 1024 * 1024
SAFE_GAL_NAME_RE = re.compile(r"^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp|mp4|webm)$")


DRIVE_FILE_ID_RE = re.compile(r"/file/d/([a-zA-Z0-9_-]{10,})")
DRIVE_FOLDER_RE = re.compile(r"drive\.google\.com/drive/(?:u/\d+/)?folders/([a-zA-Z0-9_-]{10,})")


def _validate_http_url(raw: str) -> str:
    clean = raw.strip()
    parsed = urlparse(clean)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="URL must start with http:// or https://")
    return clean


def _classify_external_url(raw: str) -> tuple[str, str]:
    """Classify an external link as a direct image (Google Drive photo) or external link (video / Drive folder)."""
    clean = _validate_http_url(raw)
    parsed = urlparse(clean)
    host = (parsed.netloc or "").lower()
    if "drive.google.com" in host:
        if DRIVE_FOLDER_RE.search(clean):
            return "video_link", clean
        file_match = DRIVE_FILE_ID_RE.search(clean)
        file_id = file_match.group(1) if file_match else None
        if not file_id:
            qs = parse_qs(parsed.query)
            if qs.get("id"):
                cand = qs["id"][0].strip()
                if re.fullmatch(r"[a-zA-Z0-9_-]{10,}", cand):
                    file_id = cand
        if file_id:
            return "photo", f"https://drive.google.com/thumbnail?id={file_id}&sz=w1600"
    return "video_link", clean


def _to_out(db: Session, g: GalleryItem, *, staff_view: bool = False) -> GalleryItemOut:
    ev = db.scalar(select(Event).where(Event.id == g.event_id))
    media_url = None
    if g.stored_filename:
        media_url = (
            f"/api/v1/staff/gallery/media/{g.stored_filename}"
            if staff_view
            else f"/api/v1/public/gallery/media/{g.stored_filename}"
        )
    return GalleryItemOut(
        id=g.id,
        event_id=g.event_id,
        event_title=ev.title if ev else "Event",
        album=g.album,
        media_type=g.media_type,
        media_url=media_url,
        external_url=g.external_url,
        caption=g.caption,
        is_published=g.is_published,
        created_at=g.created_at,
    )


def _unlink_quietly(filename: str | None) -> None:
    if filename and SAFE_GAL_NAME_RE.match(filename):
        p = (GALLERY_DIR / filename).resolve()
        if p.parent == GALLERY_DIR.resolve() and p.exists():
            p.unlink(missing_ok=True)


# ==================== STAFF GALLERY (ADMIN & MODERATOR) ====================
staff_gallery_router = APIRouter(prefix="/api/v1/staff/gallery", tags=["Staff Gallery"])


@staff_gallery_router.get("", response_model=list[GalleryItemOut])
def staff_list_gallery(
    event_id: str | None = Query(default=None),
    album: str | None = Query(default=None),
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    stmt = select(GalleryItem).order_by(GalleryItem.created_at.desc())
    if event_id:
        stmt = stmt.where(GalleryItem.event_id == event_id)
    if album and album.strip():
        stmt = stmt.where(GalleryItem.album == album.strip())
    rows = db.scalars(stmt).all()
    return [_to_out(db, g, staff_view=True) for g in rows]


@staff_gallery_router.post("/upload", response_model=GalleryItemOut, status_code=status.HTTP_201_CREATED)
def staff_upload_gallery_media(
    event_id: str = Form(...),
    album: str = Form("General"),
    caption: str = Form(""),
    is_published: bool = Form(False),
    file: UploadFile = File(...),
    staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    if not db.scalar(select(Event).where(Event.id == event_id)):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")

    ext = Path(file.filename or "").suffix.lower()
    if ext in ALLOWED_PHOTO_EXTS:
        media_type, max_bytes = "photo", MAX_PHOTO_BYTES
    elif ext in ALLOWED_VIDEO_EXTS:
        media_type, max_bytes = "video_upload", MAX_VIDEO_BYTES
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Allowed formats: PNG, JPG, JPEG, WEBP (10 MB) or MP4, WEBM (50 MB).",
        )

    content = file.file.read(max_bytes + 1)
    if len(content) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty.")
    if len(content) > max_bytes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File exceeds maximum allowed size.")

    stored = f"gal_{uuid.uuid4().hex}{ext}"
    (GALLERY_DIR / stored).write_bytes(content)

    item = GalleryItem(
        event_id=event_id,
        album=album.strip() or "General",
        media_type=media_type,
        stored_filename=stored,
        original_filename=(file.filename or stored)[:200],
        caption=caption.strip(),
        is_published=is_published,
        created_by_id=staff.id,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return _to_out(db, item, staff_view=True)


@staff_gallery_router.post("/upload-batch", response_model=list[GalleryItemOut], status_code=status.HTTP_201_CREATED)
def staff_upload_gallery_batch(
    event_id: str = Form(...),
    album: str = Form("General"),
    caption: str = Form(""),
    is_published: bool = Form(False),
    files: list[UploadFile] = File(...),
    staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    if not db.scalar(select(Event).where(Event.id == event_id)):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    if not files:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Select at least one file to upload.")
    if len(files) > 25:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Upload up to 25 files at a time.")

    saved_names: list[str] = []
    created_items: list[GalleryItem] = []
    try:
        for file in files:
            ext = Path(file.filename or "").suffix.lower()
            if ext in ALLOWED_PHOTO_EXTS:
                media_type, max_bytes = "photo", MAX_PHOTO_BYTES
            elif ext in ALLOWED_VIDEO_EXTS:
                media_type, max_bytes = "video_upload", MAX_VIDEO_BYTES
            else:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Unsupported format for '{file.filename}'. Allowed: PNG, JPG, JPEG, WEBP (10 MB) or MP4, WEBM (50 MB).",
                )
            content = file.file.read(max_bytes + 1)
            if len(content) == 0:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"File '{file.filename}' is empty.")
            if len(content) > max_bytes:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"File '{file.filename}' exceeds maximum allowed size.")

            stored = f"gal_{uuid.uuid4().hex}{ext}"
            (GALLERY_DIR / stored).write_bytes(content)
            saved_names.append(stored)

            item = GalleryItem(
                event_id=event_id,
                album=album.strip() or "General",
                media_type=media_type,
                stored_filename=stored,
                original_filename=(file.filename or stored)[:200],
                caption=caption.strip(),
                is_published=is_published,
                created_by_id=staff.id,
            )
            db.add(item)
            created_items.append(item)

        db.commit()
    except Exception:
        db.rollback()
        for fn in saved_names:
            _unlink_quietly(fn)
        raise

    for it in created_items:
        db.refresh(it)
    return [_to_out(db, it, staff_view=True) for it in created_items]


@staff_gallery_router.post("/link", response_model=GalleryItemOut, status_code=status.HTTP_201_CREATED)
def staff_add_video_link(
    body: GalleryLinkCreateRequest,
    staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    if not db.scalar(select(Event).where(Event.id == body.event_id)):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    media_type, clean_url = _classify_external_url(body.external_url)

    item = GalleryItem(
        event_id=body.event_id,
        album=body.album.strip() or "General",
        media_type=media_type,
        external_url=clean_url,
        caption=body.caption.strip(),
        is_published=body.is_published,
        created_by_id=staff.id,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return _to_out(db, item, staff_view=True)


@staff_gallery_router.get("/media/{filename}")
def staff_stream_gallery_media(
    filename: str,
    _staff: AuthenticatedPrincipal = Depends(require_staff),
):
    if not SAFE_GAL_NAME_RE.match(filename):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid filename.")
    path = (GALLERY_DIR / filename).resolve()
    if path.parent != GALLERY_DIR.resolve() or not path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media file not found.")
    return FileResponse(path)


@staff_gallery_router.patch("/{item_id}", response_model=GalleryItemOut)
def staff_update_gallery_item(
    item_id: str,
    body: GalleryUpdateRequest,
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    item = db.scalar(select(GalleryItem).where(GalleryItem.id == item_id))
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gallery item not found.")
    patch = body.model_dump(exclude_unset=True)
    for k, v in patch.items():
        setattr(item, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    db.refresh(item)
    return _to_out(db, item, staff_view=True)


@staff_gallery_router.delete("/{item_id}")
def staff_delete_gallery_item(
    item_id: str,
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    item = db.scalar(select(GalleryItem).where(GalleryItem.id == item_id))
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gallery item not found.")
    old = item.stored_filename
    db.delete(item)
    db.commit()
    _unlink_quietly(old)
    return {"message": "Gallery item deleted.", "id": item_id}


# ==================== PUBLIC GALLERY (PUBLISHED ONLY) ====================
public_gallery_router = APIRouter(prefix="/api/v1/public/gallery", tags=["Public Gallery"])


@public_gallery_router.get("", response_model=list[GalleryItemOut])
def public_list_gallery(
    event_id: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    stmt = select(GalleryItem).where(GalleryItem.is_published.is_(True)).order_by(GalleryItem.created_at.desc())
    if event_id:
        stmt = stmt.where(GalleryItem.event_id == event_id)
    rows = db.scalars(stmt).all()
    return [_to_out(db, g, staff_view=False) for g in rows]


@public_gallery_router.get("/media/{filename}")
def public_stream_published_media(filename: str, db: Session = Depends(get_db)):
    if not SAFE_GAL_NAME_RE.match(filename):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid filename.")
    # Strictly block direct access to unpublished draft files
    item = db.scalar(
        select(GalleryItem).where(GalleryItem.stored_filename == filename, GalleryItem.is_published.is_(True))
    )
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media not found.")
    path = (GALLERY_DIR / filename).resolve()
    if path.parent != GALLERY_DIR.resolve() or not path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media file missing.")
    return FileResponse(path)
