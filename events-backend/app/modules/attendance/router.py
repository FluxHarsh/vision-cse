import csv
import io

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth.dependencies import AuthenticatedPrincipal, require_staff, require_user
from app.core.database import get_db
from app.models.attendance import AttendanceRecord
from app.models.event import Event
from app.models.registration import Registration
from app.services.event_lifecycle import is_event_started
from app.schemas.attendance import (
    AttendanceActionResponse,
    AttendanceEntryOut,
    AttendanceManualRequest,
    AttendanceScanRequest,
    AttendanceSummaryResponse,
    UserPassOut,
)


def _build_entry(
    db: Session,
    reg: Registration,
    att: AttendanceRecord | None,
    *,
    event_title: str | None = None,
) -> AttendanceEntryOut:
    if event_title is None:
        ev = db.scalar(select(Event).where(Event.id == reg.event_id))
        event_title = ev.title if ev else "Unknown Event"
    return AttendanceEntryOut(
        registration_id=reg.id,
        registration_code=reg.registration_code,
        event_id=reg.event_id,
        event_title=event_title,
        full_name=reg.full_name,
        email=reg.email,
        phone=reg.phone,
        qr_token=reg.qr_token,
        is_present=att is not None,
        method=att.method if att else None,
        marked_by_name=att.marked_by_name if att else None,
        marked_at=att.marked_at if att else None,
    )


def _mark_attendance(
    db: Session,
    reg: Registration,
    staff: AuthenticatedPrincipal,
    method: str,
) -> AttendanceEntryOut:
    if reg.status != "confirmed":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{reg.full_name} ({reg.registration_code}) is not confirmed (status: {reg.status}).",
        )

    ev = db.scalar(select(Event).where(Event.id == reg.event_id))
    if ev and not is_event_started(ev):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Attendance opens on {ev.event_date}. Cannot mark attendance before the event starts.",
        )

    existing = db.scalar(
        select(AttendanceRecord).where(
            AttendanceRecord.event_id == reg.event_id,
            AttendanceRecord.registration_id == reg.id,
        )
    )
    if existing:
        stamp = existing.marked_at.strftime("%Y-%m-%d %H:%M UTC")
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Duplicate blocked: {reg.full_name} ({reg.registration_code}) was already marked present at {stamp} by {existing.marked_by_name}.",
        )

    record = AttendanceRecord(
        event_id=reg.event_id,
        registration_id=reg.id,
        method=method,
        marked_by_id=staff.id,
        marked_by_name=staff.full_name,
    )
    db.add(record)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Duplicate blocked: {reg.full_name} ({reg.registration_code}) is already marked present.",
        ) from exc

    db.refresh(record)
    return _build_entry(db, reg, record)


# ==================== USER QR PASS (/api/v1/user/passes) ====================
user_passes_router = APIRouter(prefix="/api/v1/user", tags=["User QR Pass"])


@user_passes_router.get("/passes", response_model=list[UserPassOut])
def user_get_my_passes(
    user: AuthenticatedPrincipal = Depends(require_user),
    db: Session = Depends(get_db),
):
    regs = db.scalars(
        select(Registration)
        .where(Registration.email == user.email.lower())
        .order_by(Registration.created_at.desc())
    ).all()
    out: list[UserPassOut] = []
    for reg in regs:
        ev = db.scalar(select(Event).where(Event.id == reg.event_id))
        att = db.scalar(
            select(AttendanceRecord).where(
                AttendanceRecord.event_id == reg.event_id,
                AttendanceRecord.registration_id == reg.id,
            )
        )
        out.append(
            UserPassOut(
                registration_id=reg.id,
                registration_code=reg.registration_code,
                event_id=reg.event_id,
                event_title=ev.title if ev else "Event",
                event_date=ev.event_date if ev else "",
                event_time=ev.event_time if ev else "",
                venue=ev.venue if ev else "",
                status=reg.status,
                qr_token=reg.qr_token if reg.status == "confirmed" else "",
                is_present=att is not None,
                marked_at=att.marked_at if att else None,
                marked_by_name=att.marked_by_name if att else None,
            )
        )
    return out


# ==================== STAFF ATTENDANCE (/api/v1/staff/attendance) ====================
staff_attendance_router = APIRouter(prefix="/api/v1/staff/attendance", tags=["Staff Attendance"])


@staff_attendance_router.get("", response_model=AttendanceSummaryResponse)
def staff_list_attendance(
    event_id: str | None = Query(default=None),
    att_filter: str = Query(default="all", alias="filter"),
    search: str | None = Query(default=None),
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    stmt = select(Registration).where(Registration.status == "confirmed").order_by(Registration.full_name.asc())
    if event_id:
        stmt = stmt.where(Registration.event_id == event_id)
    confirmed = db.scalars(stmt).all()

    att_stmt = select(AttendanceRecord)
    if event_id:
        att_stmt = att_stmt.where(AttendanceRecord.event_id == event_id)
    att_rows = db.scalars(att_stmt).all()
    att_map = {(a.event_id, a.registration_id): a for a in att_rows}
    events_map = (
        {e.id: e.title for e in db.scalars(select(Event).where(Event.id.in_({r.event_id for r in confirmed}))).all()}
        if confirmed else {}
    )

    all_entries = [
        _build_entry(
            db,
            r,
            att_map.get((r.event_id, r.id)),
            event_title=events_map.get(r.event_id, "Unknown Event"),
        )
        for r in confirmed
    ]
    total = len(all_entries)
    present_count = sum(1 for e in all_entries if e.is_present)
    absent_count = total - present_count
    rate = round((present_count / total) * 100) if total > 0 else 0

    filtered = all_entries
    if att_filter == "present":
        filtered = [e for e in filtered if e.is_present]
    elif att_filter == "absent":
        filtered = [e for e in filtered if not e.is_present]

    if search and search.strip():
        q = search.strip().lower()
        filtered = [
            e for e in filtered
            if q in e.full_name.lower() or q in e.email.lower() or q in e.registration_code.lower() or q in e.qr_token.lower()
        ]

    return AttendanceSummaryResponse(
        total_confirmed=total,
        present_count=present_count,
        absent_count=absent_count,
        attendance_rate_pct=rate,
        records=filtered,
    )


@staff_attendance_router.post("/scan", response_model=AttendanceActionResponse, status_code=status.HTTP_201_CREATED)
def staff_scan_qr(
    body: AttendanceScanRequest,
    staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    token = body.qr_token.strip().upper()
    reg = db.scalar(select(Registration).where(Registration.qr_token == token))
    if not reg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Invalid QR code '{token}'.")
    if body.event_id and reg.event_id != body.event_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This QR code belongs to a different event.")

    entry = _mark_attendance(db, reg, staff, method="qr")
    return AttendanceActionResponse(
        message=f"Checked in: {entry.full_name} ({entry.registration_code}) marked Present.",
        entry=entry,
    )


@staff_attendance_router.post("/manual", response_model=AttendanceActionResponse, status_code=status.HTTP_201_CREATED)
def staff_mark_manual(
    body: AttendanceManualRequest,
    staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    reg = db.scalar(select(Registration).where(Registration.id == body.registration_id))
    if not reg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Registration not found.")
    entry = _mark_attendance(db, reg, staff, method="manual")
    return AttendanceActionResponse(
        message=f"Manually marked Present: {entry.full_name} ({entry.registration_code}).",
        entry=entry,
    )


@staff_attendance_router.delete("/{registration_id}")
def staff_unmark_attendance(
    registration_id: str,
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    att = db.scalar(select(AttendanceRecord).where(AttendanceRecord.registration_id == registration_id))
    if not att:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Participant is not marked present.")
    db.delete(att)
    db.commit()
    return {"message": "Attendance mark removed.", "registration_id": registration_id}


@staff_attendance_router.get("/export")
def staff_export_attendance_csv(
    event_id: str | None = Query(default=None),
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    stmt = select(Registration).where(Registration.status == "confirmed").order_by(Registration.full_name.asc())
    if event_id:
        stmt = stmt.where(Registration.event_id == event_id)
    confirmed = db.scalars(stmt).all()
    att_rows = db.scalars(select(AttendanceRecord)).all()
    att_map = {(a.event_id, a.registration_id): a for a in att_rows}

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Reg Code", "Name", "Email", "Phone", "QR Token", "Attendance", "Method", "Marked At", "Marked By"])
    for r in confirmed:
        att = att_map.get((r.event_id, r.id))
        writer.writerow([
            r.registration_code,
            r.full_name,
            r.email,
            r.phone,
            r.qr_token,
            "Present" if att else "Absent",
            att.method if att else "",
            att.marked_at.isoformat() if att else "",
            att.marked_by_name if att else "",
        ])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=vision-cse-attendance.csv"},
    )
