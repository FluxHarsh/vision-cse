import csv
import io
import re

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
from app.schemas.attendance import (
    AttendanceActionResponse,
    AttendanceEntryOut,
    AttendanceManualRequest,
    AttendanceScanRequest,
    AttendanceSummaryResponse,
    EventDayOut,
    UserPassOut,
)
from app.services.event_lifecycle import get_attendance_gate, get_event_days, today_ist

_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _format_event_days(ev: Event | None) -> list[EventDayOut]:
    if not ev:
        return []
    days = get_event_days(ev)
    return [
        EventDayOut(
            day_number=idx,
            date=d.isoformat(),
            label=f"Day {idx} ({d.strftime('%d %b')})",
        )
        for idx, d in enumerate(days, start=1)
    ]


def _pick_default_event(db: Session, event_id: str | None) -> Event | None:
    if event_id:
        return db.scalar(select(Event).where(Event.id == event_id))
    active = db.scalar(select(Event).where(Event.is_active.is_(True)).order_by(Event.created_at.desc()).limit(1))
    if active:
        return active
    return db.scalar(select(Event).order_by(Event.is_archived.asc(), Event.created_at.desc()).limit(1))


def _resolve_selected_date(requested: str | None, event_day_strs: list[str], gate_state: str, today_str: str) -> str:
    val = (requested or "").strip().lower()
    if val == "all":
        return "all"
    if val and _ISO_DATE_RE.match(val):
        return val
    # Auto-default to today if live event day -> naturally refreshes each day!
    if today_str in event_day_strs:
        return today_str
    if gate_state == "ended" and len(event_day_strs) > 1:
        return "all"
    if event_day_strs:
        return event_day_strs[0]
    return "all"


def _build_entry(
    reg: Registration,
    active_att: AttendanceRecord | None,
    *,
    event_title: str,
    reg_atts: list[AttendanceRecord],
    total_event_days: int,
    event_day_set: set[str] | None = None,
) -> AttendanceEntryOut:
    attended_dates = sorted({a.attendance_date for a in reg_atts if a.attendance_date})
    if event_day_set:
        present_in_schedule = len([d for d in attended_dates if d in event_day_set])
        attended_all = total_event_days > 0 and present_in_schedule >= total_event_days
    else:
        attended_all = total_event_days > 0 and len(attended_dates) >= total_event_days
    return AttendanceEntryOut(
        registration_id=reg.id,
        registration_code=reg.registration_code,
        event_id=reg.event_id,
        event_title=event_title,
        full_name=reg.full_name,
        email=reg.email,
        phone=reg.phone,
        participant_type=getattr(reg, "participant_type", "outside") or "outside",
        scholar_number=getattr(reg, "scholar_number", None),
        qr_token=reg.qr_token,
        is_present=active_att is not None,
        attendance_date=active_att.attendance_date if active_att else None,
        method=active_att.method if active_att else None,
        marked_by_name=active_att.marked_by_name if active_att else None,
        marked_at=active_att.marked_at if active_att else None,
        days_attended=attended_dates,
        days_present_count=len(attended_dates),
        total_event_days=total_event_days,
        attended_all_days=attended_all,
    )


def _mark_attendance(
    db: Session,
    reg: Registration,
    staff: AuthenticatedPrincipal,
    method: str,
    requested_date: str | None = None,
) -> AttendanceEntryOut:
    if reg.status != "confirmed":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{reg.full_name} ({reg.registration_code}) is not confirmed (status: {reg.status}).",
        )

    ev = db.scalar(select(Event).where(Event.id == reg.event_id))
    if not ev:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")

    today = today_ist()
    today_str = today.isoformat()
    gate_open, _gate_state, gate_msg = get_attendance_gate(ev, today=today)
    if not gate_open:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=gate_msg,
        )

    req_clean = (requested_date or "").strip()
    if req_clean and req_clean != "all" and req_clean != today_str:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Attendance can only be marked for today's live event day ({today_str}). Past and future days are locked.",
        )

    existing = db.scalar(
        select(AttendanceRecord).where(
            AttendanceRecord.event_id == reg.event_id,
            AttendanceRecord.registration_id == reg.id,
            AttendanceRecord.attendance_date == today_str,
        )
    )
    if existing:
        stamp = existing.marked_at.strftime("%Y-%m-%d %H:%M UTC")
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Duplicate blocked: {reg.full_name} ({reg.registration_code}) was already marked present "
                f"for {today_str} at {stamp} by {existing.marked_by_name}."
            ),
        )

    record = AttendanceRecord(
        event_id=reg.event_id,
        registration_id=reg.id,
        attendance_date=today_str,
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
            detail=f"Duplicate blocked: {reg.full_name} ({reg.registration_code}) is already marked present for {today_str}.",
        ) from exc

    db.refresh(record)
    all_reg_atts = list(
        db.scalars(
            select(AttendanceRecord)
            .where(AttendanceRecord.event_id == reg.event_id, AttendanceRecord.registration_id == reg.id)
            .order_by(AttendanceRecord.attendance_date.asc())
        ).all()
    )
    event_days = get_event_days(ev)
    return _build_entry(
        reg,
        record,
        event_title=ev.title,
        reg_atts=all_reg_atts,
        total_event_days=len(event_days),
        event_day_set={d.isoformat() for d in event_days},
    )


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
        atts = list(
            db.scalars(
                select(AttendanceRecord)
                .where(
                    AttendanceRecord.event_id == reg.event_id,
                    AttendanceRecord.registration_id == reg.id,
                )
                .order_by(AttendanceRecord.attendance_date.asc(), AttendanceRecord.marked_at.asc())
            ).all()
        )
        latest = atts[-1] if atts else None
        days_attended = sorted({a.attendance_date for a in atts if a.attendance_date})
        total_days = len(get_event_days(ev)) if ev else 0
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
                is_present=len(atts) > 0,
                days_attended=days_attended,
                total_event_days=total_days,
                marked_at=latest.marked_at if latest else None,
                marked_by_name=latest.marked_by_name if latest else None,
            )
        )
    return out


# ==================== STAFF ATTENDANCE (/api/v1/staff/attendance) ====================
staff_attendance_router = APIRouter(prefix="/api/v1/staff/attendance", tags=["Staff Attendance"])


@staff_attendance_router.get("", response_model=AttendanceSummaryResponse)
def staff_list_attendance(
    event_id: str | None = Query(default=None),
    selected_date: str | None = Query(default=None, alias="date"),
    att_filter: str = Query(default="all", alias="filter"),
    participant_type: str = Query(default="all"),
    search: str | None = Query(default=None),
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    today = today_ist()
    today_str = today.isoformat()
    ev = _pick_default_event(db, event_id)
    if not ev:
        return AttendanceSummaryResponse(
            event_id=None,
            event_title="",
            event_days=[],
            selected_date="all",
            today_date=today_str,
            gate_open=False,
            gate_state="no_date",
            gate_message="No events created yet.",
            total_confirmed=0,
            present_count=0,
            absent_count=0,
            attendance_rate_pct=0,
            manit_count=0,
            outside_count=0,
            all_days_present_count=0,
            records=[],
        )

    event_days_out = _format_event_days(ev)
    event_day_strs = [d.date for d in event_days_out]
    event_day_set = set(event_day_strs)
    total_days = len(event_day_strs)
    gate_open, gate_state, gate_msg = get_attendance_gate(ev, today=today)
    resolved_date = _resolve_selected_date(selected_date, event_day_strs, gate_state, today_str)

    confirmed = db.scalars(
        select(Registration)
        .where(Registration.event_id == ev.id, Registration.status == "confirmed")
        .order_by(Registration.full_name.asc())
    ).all()

    att_rows = db.scalars(
        select(AttendanceRecord)
        .where(AttendanceRecord.event_id == ev.id)
        .order_by(AttendanceRecord.attendance_date.asc(), AttendanceRecord.marked_at.asc())
    ).all()
    atts_by_reg: dict[str, list[AttendanceRecord]] = {}
    for a in att_rows:
        atts_by_reg.setdefault(a.registration_id, []).append(a)

    all_entries: list[AttendanceEntryOut] = []
    for r in confirmed:
        reg_atts = atts_by_reg.get(r.id, [])
        if resolved_date == "all":
            active_att = reg_atts[-1] if reg_atts else None
        else:
            active_att = next((a for a in reg_atts if a.attendance_date == resolved_date), None)
        all_entries.append(
            _build_entry(
                r,
                active_att,
                event_title=ev.title,
                reg_atts=reg_atts,
                total_event_days=total_days,
                event_day_set=event_day_set,
            )
        )

    manit_count = sum(1 for e in all_entries if e.participant_type == "manit")
    outside_count = sum(1 for e in all_entries if e.participant_type != "manit")
    all_days_present_count = sum(1 for e in all_entries if e.attended_all_days)

    p_type = (participant_type or "all").strip().lower()
    scoped = all_entries
    if p_type == "manit":
        scoped = [e for e in scoped if e.participant_type == "manit"]
    elif p_type == "outside":
        scoped = [e for e in scoped if e.participant_type != "manit"]

    total = len(scoped)
    present_count = sum(1 for e in scoped if e.is_present)
    absent_count = total - present_count
    rate = round((present_count / total) * 100) if total > 0 else 0

    filtered = scoped
    f_val = (att_filter or "all").strip().lower()
    if f_val == "present":
        filtered = [e for e in filtered if e.is_present]
    elif f_val == "absent":
        filtered = [e for e in filtered if not e.is_present]
    elif f_val == "all_days":
        filtered = [e for e in filtered if e.attended_all_days]
    elif f_val == "partial":
        filtered = [e for e in filtered if e.days_present_count > 0 and not e.attended_all_days]

    if search and search.strip():
        q = search.strip().lower()
        filtered = [
            e for e in filtered
            if q in e.full_name.lower()
            or q in e.email.lower()
            or q in e.registration_code.lower()
            or q in e.qr_token.lower()
            or (e.scholar_number and q in e.scholar_number.lower())
        ]

    return AttendanceSummaryResponse(
        event_id=ev.id,
        event_title=ev.title,
        event_days=event_days_out,
        selected_date=resolved_date,
        today_date=today_str,
        gate_open=gate_open,
        gate_state=gate_state,
        gate_message=gate_msg,
        total_confirmed=total,
        present_count=present_count,
        absent_count=absent_count,
        attendance_rate_pct=rate,
        manit_count=manit_count,
        outside_count=outside_count,
        all_days_present_count=all_days_present_count,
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

    entry = _mark_attendance(db, reg, staff, method="qr", requested_date=body.date)
    return AttendanceActionResponse(
        message=f"Checked in for {entry.attendance_date}: {entry.full_name} ({entry.registration_code}) marked Present.",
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
    entry = _mark_attendance(db, reg, staff, method="manual", requested_date=body.date)
    return AttendanceActionResponse(
        message=f"Manually marked Present for {entry.attendance_date}: {entry.full_name} ({entry.registration_code}).",
        entry=entry,
    )


@staff_attendance_router.delete("/{registration_id}")
def staff_unmark_attendance(
    registration_id: str,
    target_date: str | None = Query(default=None, alias="date"),
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    date_clean = (target_date or "").strip()
    if date_clean and date_clean != "all":
        att = db.scalar(
            select(AttendanceRecord).where(
                AttendanceRecord.registration_id == registration_id,
                AttendanceRecord.attendance_date == date_clean,
            )
        )
    else:
        today_str = today_ist().isoformat()
        att = db.scalar(
            select(AttendanceRecord).where(
                AttendanceRecord.registration_id == registration_id,
                AttendanceRecord.attendance_date == today_str,
            )
        )
        if not att:
            rows = db.scalars(
                select(AttendanceRecord).where(AttendanceRecord.registration_id == registration_id)
            ).all()
            if len(rows) == 1:
                att = rows[0]
            elif len(rows) > 1:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Multiple attendance days exist for this participant. Specify ?date=YYYY-MM-DD to unmark a specific day.",
                )

    if not att:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Participant is not marked present for that day.")
    removed_date = att.attendance_date
    db.delete(att)
    db.commit()
    return {"message": f"Attendance mark removed for {removed_date}.", "registration_id": registration_id, "date": removed_date}


@staff_attendance_router.get("/export")
def staff_export_attendance_csv(
    event_id: str | None = Query(default=None),
    selected_date: str | None = Query(default="all", alias="date"),
    att_filter: str = Query(default="all", alias="filter"),
    participant_type: str = Query(default="all"),
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    ev = _pick_default_event(db, event_id)
    if not ev:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No event found to export.")

    event_days_out = _format_event_days(ev)
    event_day_strs = [d.date for d in event_days_out]
    event_day_set = set(event_day_strs)
    total_days = len(event_day_strs)

    date_val = (selected_date or "all").strip().lower()
    is_single_day = bool(date_val != "all" and _ISO_DATE_RE.match(date_val))

    confirmed = db.scalars(
        select(Registration)
        .where(Registration.event_id == ev.id, Registration.status == "confirmed")
        .order_by(Registration.full_name.asc())
    ).all()
    att_rows = db.scalars(
        select(AttendanceRecord)
        .where(AttendanceRecord.event_id == ev.id)
        .order_by(AttendanceRecord.attendance_date.asc(), AttendanceRecord.marked_at.asc())
    ).all()
    atts_by_reg: dict[str, list[AttendanceRecord]] = {}
    for a in att_rows:
        atts_by_reg.setdefault(a.registration_id, []).append(a)

    p_type = (participant_type or "all").strip().lower()
    f_val = (att_filter or "all").strip().lower()

    buf = io.StringIO()
    writer = csv.writer(buf)

    headers = ["Reg Code", "Name", "Email", "Phone", "Type", "Scholar No"]
    for d in event_days_out:
        headers.append(f"Day {d.day_number} ({d.date})")
    headers.extend(["Days Attended", "Total Event Days", "Attended All Days"])
    if is_single_day:
        headers.extend([f"Status ({date_val})", "Method", "Marked At", "Marked By"])
    headers.append("QR Token")
    writer.writerow(headers)

    for r in confirmed:
        r_type = getattr(r, "participant_type", "outside") or "outside"
        if p_type == "manit" and r_type != "manit":
            continue
        if p_type == "outside" and r_type == "manit":
            continue

        reg_atts = atts_by_reg.get(r.id, [])
        att_by_date = {a.attendance_date: a for a in reg_atts}
        attended_dates = sorted(att_by_date.keys())
        present_in_schedule = len([d for d in attended_dates if d in event_day_set]) if event_day_set else len(attended_dates)
        attended_all = total_days > 0 and present_in_schedule >= total_days
        day_att = att_by_date.get(date_val) if is_single_day else (reg_atts[-1] if reg_atts else None)
        is_present_here = day_att is not None

        if f_val == "present" and not is_present_here:
            continue
        if f_val == "absent" and is_present_here:
            continue
        if f_val == "all_days" and not attended_all:
            continue
        if f_val == "partial" and not (len(attended_dates) > 0 and not attended_all):
            continue

        row = [
            r.registration_code,
            r.full_name,
            r.email,
            r.phone,
            "MANIT" if r_type == "manit" else "Non-MANIT",
            getattr(r, "scholar_number", "") or "",
        ]
        for d in event_days_out:
            row.append("Present" if d.date in att_by_date else "Absent")
        row.extend([
            len(attended_dates),
            total_days,
            "Yes" if attended_all else "No",
        ])
        if is_single_day:
            row.extend([
                "Present" if day_att else "Absent",
                day_att.method if day_att else "",
                day_att.marked_at.isoformat() if day_att else "",
                day_att.marked_by_name if day_att else "",
            ])
        row.append(r.qr_token)
        writer.writerow(row)

    parts = ["attendance"]
    if p_type in ("manit", "outside"):
        parts.append("manit" if p_type == "manit" else "non-manit")
    if is_single_day:
        parts.append(date_val)
    elif f_val == "all_days":
        parts.append("all-days-present")
    else:
        parts.append("all-days")
    if f_val in ("present", "absent", "partial"):
        parts.append(f_val)
    filename = "-".join(parts) + ".csv"

    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
