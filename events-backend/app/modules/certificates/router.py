import io
import re
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.auth.dependencies import AuthenticatedPrincipal, require_admin, require_user
from app.core.config import settings
from app.core.database import get_db
from app.models.attendance import AttendanceRecord
from app.models.certificate import Certificate, CertificateTemplate
from app.models.event import Event
from app.models.registration import Registration
from app.schemas.certificate import (
    AdminCertificateOverview,
    CertificateGenerateRequest,
    CertificateGenerateResponse,
    CertificateOut,
    CertificateTemplateOut,
    NameLayoutSchema,
)
from app.services.certificate_renderer import render_certificate_pdf, render_template_to_png_bytes
from app.services.event_lifecycle import get_event_days
from app.services.mailer import send_email

CERT_BASE_DIR = Path(__file__).resolve().parents[3] / "uploads" / "private_certificates"
TEMPLATE_DIR = CERT_BASE_DIR / "templates"
PDF_DIR = CERT_BASE_DIR / "issued"
TEMPLATE_DIR.mkdir(parents=True, exist_ok=True)
PDF_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_TEMPLATE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".pdf"}
MAX_TEMPLATE_BYTES = 10 * 1024 * 1024  # 10 MB
SAFE_CERT_FILE_RE = re.compile(r"^[a-zA-Z0-9_-]+\.(png|pdf)$")


def _unlink_quietly(base: Path, filename: str | None) -> None:
    if filename and SAFE_CERT_FILE_RE.match(filename):
        p = (base / filename).resolve()
        if p.parent == base.resolve() and p.exists():
            p.unlink(missing_ok=True)


def _slug_filename(name: str) -> str:
    clean = re.sub(r"[^a-zA-Z0-9]+", "_", name.strip()).strip("_") or "certificate"
    return f"{clean[:60]}.pdf"


def _to_template_out(t: CertificateTemplate) -> CertificateTemplateOut:
    return CertificateTemplateOut(
        id=t.id,
        event_id=t.event_id,
        original_filename=t.original_filename,
        preview_url=f"/api/v1/admin/certificates/template/{t.event_id}/preview?v={int(t.updated_at.timestamp())}",
        image_width=t.image_width,
        image_height=t.image_height,
        layout=NameLayoutSchema.model_validate(t.layout_json or {}),
        updated_at=t.updated_at,
    )


def _to_cert_out(db: Session, c: Certificate, *, admin_link: bool = True) -> CertificateOut:
    ev = db.scalar(select(Event).where(Event.id == c.event_id))
    prefix = "/api/v1/admin/certificates" if admin_link else "/api/v1/user/certificates"
    return CertificateOut(
        id=c.id,
        event_id=c.event_id,
        event_title=ev.title if ev else "Event",
        registration_id=c.registration_id,
        participant_name=c.participant_name,
        participant_email=c.participant_email,
        download_url=f"{prefix}/{c.id}/download",
        issued_at=c.issued_at,
    )


def _eligible_registrations(db: Session, event_id: str, *, require_all_days: bool = False) -> list[Registration]:
    """Eligibility rule: confirmed participants attending >= 1 day (or ALL event days when toggled)."""
    if not require_all_days:
        attended_reg_ids = (
            select(AttendanceRecord.registration_id)
            .where(AttendanceRecord.event_id == event_id)
            .distinct()
        )
        return list(
            db.scalars(
                select(Registration)
                .where(
                    Registration.event_id == event_id,
                    Registration.status == "confirmed",
                    Registration.id.in_(attended_reg_ids),
                )
                .order_by(Registration.full_name.asc())
            ).all()
        )

    ev = db.scalar(select(Event).where(Event.id == event_id))
    event_day_strs = {d.isoformat() for d in get_event_days(ev)} if ev else set()
    total_days = len(event_day_strs)
    att_rows = db.scalars(
        select(AttendanceRecord).where(AttendanceRecord.event_id == event_id)
    ).all()
    dates_by_reg: dict[str, set[str]] = {}
    for a in att_rows:
        if not event_day_strs or a.attendance_date in event_day_strs:
            dates_by_reg.setdefault(a.registration_id, set()).add(a.attendance_date)

    if total_days == 0:
        qualified_ids = set(dates_by_reg.keys())
    else:
        qualified_ids = {rid for rid, dset in dates_by_reg.items() if len(dset) >= total_days}

    if not qualified_ids:
        return []
    return list(
        db.scalars(
            select(Registration)
            .where(
                Registration.event_id == event_id,
                Registration.status == "confirmed",
                Registration.id.in_(qualified_ids),
            )
            .order_by(Registration.full_name.asc())
        ).all()
    )


# ==================== ADMIN CERTIFICATES (ADMIN ONLY) ====================
admin_certs_router = APIRouter(prefix="/api/v1/admin/certificates", tags=["Admin Certificates"])


@admin_certs_router.get("", response_model=AdminCertificateOverview)
def admin_certificate_overview(
    event_id: str = Query(...),
    require_all_days: bool = Query(default=False),
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    ev = db.scalar(select(Event).where(Event.id == event_id))
    total_days = len(get_event_days(ev)) if ev else 0
    tpl = db.scalar(select(CertificateTemplate).where(CertificateTemplate.event_id == event_id))
    eligible_any = _eligible_registrations(db, event_id, require_all_days=False)
    eligible_all = _eligible_registrations(db, event_id, require_all_days=True)
    eligible = eligible_all if require_all_days else eligible_any
    issued = db.scalars(
        select(Certificate).where(Certificate.event_id == event_id).order_by(Certificate.issued_at.desc())
    ).all()
    return AdminCertificateOverview(
        event_id=event_id,
        template=_to_template_out(tpl) if tpl else None,
        eligible_count=len(eligible),
        eligible_any_day_count=len(eligible_any),
        eligible_all_days_count=len(eligible_all),
        total_event_days=total_days,
        certificates=[_to_cert_out(db, c, admin_link=True) for c in issued],
    )


@admin_certs_router.post("/template", response_model=CertificateTemplateOut)
def admin_upload_template(
    event_id: str = Form(...),
    file: UploadFile = File(...),
    admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")

    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED_TEMPLATE_EXTS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Template must be PNG, JPG, JPEG, WEBP, or PDF.",
        )

    raw = file.file.read(MAX_TEMPLATE_BYTES + 1)
    if len(raw) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty.")
    if len(raw) > MAX_TEMPLATE_BYTES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Template must be 10 MB or smaller.")

    try:
        png_bytes, img_w, img_h = render_template_to_png_bytes(raw, ext)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Could not read template: {exc}") from exc

    preview_name = f"tpl_{uuid.uuid4().hex}.png"
    (TEMPLATE_DIR / preview_name).write_bytes(png_bytes)

    tpl = db.scalar(select(CertificateTemplate).where(CertificateTemplate.event_id == event_id))
    if tpl:
        old_file = tpl.preview_png_filename
        tpl.original_filename = (file.filename or preview_name)[:200]
        tpl.preview_png_filename = preview_name
        tpl.image_width = img_w
        tpl.image_height = img_h
        tpl.uploaded_by_id = admin.id
        tpl.updated_at = datetime.now(timezone.utc)
        _unlink_quietly(TEMPLATE_DIR, old_file)
    else:
        tpl = CertificateTemplate(
            event_id=event_id,
            original_filename=(file.filename or preview_name)[:200],
            preview_png_filename=preview_name,
            image_width=img_w,
            image_height=img_h,
            layout_json=NameLayoutSchema().model_dump(),
            uploaded_by_id=admin.id,
        )
        db.add(tpl)

    db.commit()
    db.refresh(tpl)
    return _to_template_out(tpl)


@admin_certs_router.get("/template/{event_id}/preview")
def admin_preview_template(
    event_id: str,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    tpl = db.scalar(select(CertificateTemplate).where(CertificateTemplate.event_id == event_id))
    if not tpl or not SAFE_CERT_FILE_RE.match(tpl.preview_png_filename):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate template not found.")
    path = (TEMPLATE_DIR / tpl.preview_png_filename).resolve()
    if path.parent != TEMPLATE_DIR.resolve() or not path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template image missing.")
    return FileResponse(path, media_type="image/png")


@admin_certs_router.put("/template/{event_id}/layout", response_model=CertificateTemplateOut)
def admin_save_layout(
    event_id: str,
    body: NameLayoutSchema,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    tpl = db.scalar(select(CertificateTemplate).where(CertificateTemplate.event_id == event_id))
    if not tpl:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Upload a certificate template first.")
    tpl.layout_json = body.model_dump()
    tpl.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(tpl)
    return _to_template_out(tpl)


@admin_certs_router.post("/generate", response_model=CertificateGenerateResponse)
def admin_generate_certificates(
    body: CertificateGenerateRequest,
    admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == body.event_id))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    tpl = db.scalar(select(CertificateTemplate).where(CertificateTemplate.event_id == body.event_id))
    if not tpl:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please upload a Canva certificate template first.")

    tpl_path = (TEMPLATE_DIR / tpl.preview_png_filename).resolve()
    if not tpl_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template image file is missing.")

    eligible = _eligible_registrations(db, body.event_id, require_all_days=body.require_all_days)
    if not eligible:
        msg = (
            "No participants have attended all event days yet."
            if body.require_all_days
            else "No participants have been marked Present for this event yet."
        )
        return CertificateGenerateResponse(
            message=msg,
            generated_count=0,
            skipped_count=0,
            total_eligible=0,
        )

    layout = tpl.layout_json or NameLayoutSchema().model_dump()
    generated = 0
    skipped = 0

    for reg in eligible:
        existing = db.scalar(
            select(Certificate).where(
                Certificate.event_id == body.event_id,
                Certificate.registration_id == reg.id,
            )
        )
        if existing and not body.regenerate_existing:
            skipped += 1
            continue

        pdf_filename = f"cert_{uuid.uuid4().hex}.pdf"
        out_path = PDF_DIR / pdf_filename
        render_certificate_pdf(tpl_path, reg.full_name, layout, out_path)

        if existing:
            old_pdf = existing.pdf_filename
            existing.participant_name = reg.full_name
            existing.pdf_filename = pdf_filename
            existing.issued_by_id = admin.id
            existing.issued_at = datetime.now(timezone.utc)
            _unlink_quietly(PDF_DIR, old_pdf)
        else:
            db.add(
                Certificate(
                    event_id=body.event_id,
                    registration_id=reg.id,
                    user_id=reg.user_id,
                    participant_name=reg.full_name,
                    participant_email=reg.email,
                    pdf_filename=pdf_filename,
                    issued_by_id=admin.id,
                )
            )
        db.commit()
        generated += 1

        if body.notify_by_email:
            send_email(
                db,
                recipient_email=reg.email,
                subject=f"Your Certificate Is Ready — {event.title}",
                body_text=(
                    f"Hi {reg.full_name},\n\n"
                    f"Your participation certificate for {event.title} is now ready!\n"
                    f"Sign in at {settings.frontend_base_url}/login to download it."
                ),
                email_type="certificate_ready",
                event_id=event.id,
            )

    return CertificateGenerateResponse(
        message=f"Generated {generated} certificate(s) (skipped {skipped} already issued).",
        generated_count=generated,
        skipped_count=skipped,
        total_eligible=len(eligible),
    )


@admin_certs_router.get("/export-zip")
def admin_export_certificates_zip(
    event_id: str = Query(...),
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    certs = db.scalars(
        select(Certificate).where(Certificate.event_id == event_id).order_by(Certificate.participant_name.asc())
    ).all()
    if not certs:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No certificates generated for this event yet.")

    buf = io.BytesIO()
    used_names: dict[str, int] = {}
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for c in certs:
            p = (PDF_DIR / c.pdf_filename).resolve()
            if p.parent == PDF_DIR.resolve() and p.exists():
                base_name = _slug_filename(c.participant_name)
                count = used_names.get(base_name, 0)
                used_names[base_name] = count + 1
                arcname = base_name if count == 0 else base_name.replace(".pdf", f"_{count + 1}.pdf")
                zf.write(p, arcname=arcname)
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="application/zip",
        headers={"Content-Disposition": "attachment; filename=vision-cse-certificates.zip"},
    )


@admin_certs_router.get("/{cert_id}/download")
def admin_download_certificate(
    cert_id: str,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    cert = db.scalar(select(Certificate).where(Certificate.id == cert_id))
    if not cert or not SAFE_CERT_FILE_RE.match(cert.pdf_filename):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate not found.")
    path = (PDF_DIR / cert.pdf_filename).resolve()
    if path.parent != PDF_DIR.resolve() or not path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate PDF file missing.")
    return FileResponse(path, media_type="application/pdf", filename=_slug_filename(cert.participant_name))


@admin_certs_router.delete("/{cert_id}")
def admin_delete_certificate(
    cert_id: str,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    cert = db.scalar(select(Certificate).where(Certificate.id == cert_id))
    if not cert:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate not found.")
    old_pdf = cert.pdf_filename
    db.delete(cert)
    db.commit()
    _unlink_quietly(PDF_DIR, old_pdf)
    return {"message": "Certificate deleted.", "id": cert_id}


# ==================== USER CERTIFICATES (OWNERSHIP CHECKED) ====================
user_certs_router = APIRouter(prefix="/api/v1/user/certificates", tags=["User Certificates"])


@user_certs_router.get("", response_model=list[CertificateOut])
def user_list_my_certificates(
    user: AuthenticatedPrincipal = Depends(require_user),
    db: Session = Depends(get_db),
):
    certs = db.scalars(
        select(Certificate)
        .where(or_(Certificate.user_id == user.id, Certificate.participant_email == user.email.lower()))
        .order_by(Certificate.issued_at.desc())
    ).all()
    return [_to_cert_out(db, c, admin_link=False) for c in certs]


@user_certs_router.get("/{cert_id}/download")
def user_download_my_certificate(
    cert_id: str,
    user: AuthenticatedPrincipal = Depends(require_user),
    db: Session = Depends(get_db),
):
    cert = db.scalar(
        select(Certificate).where(
            Certificate.id == cert_id,
            or_(Certificate.user_id == user.id, Certificate.participant_email == user.email.lower()),
        )
    )
    if not cert or not SAFE_CERT_FILE_RE.match(cert.pdf_filename):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate not found.")
    path = (PDF_DIR / cert.pdf_filename).resolve()
    if path.parent != PDF_DIR.resolve() or not path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate PDF file missing.")
    return FileResponse(path, media_type="application/pdf", filename=_slug_filename(cert.participant_name))
