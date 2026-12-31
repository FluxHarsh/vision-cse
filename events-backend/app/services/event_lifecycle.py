"""IST-aware event date lifecycle helpers.

Parses single ISO dates (`2027-01-30`), ISO ranges (`2027-01-30 to 2027-01-31`),
and human-formatted date strings produced by the admin date-range picker
(`30 Jan 2027`, `30–31 Jan 2027`, `30 Jan – 1 Feb 2027`, `30 Dec 2026 – 2 Jan 2027`).
"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))

_MONTH_MAP: dict[str, int] = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}


def now_ist() -> datetime:
    return datetime.now(IST)


def today_ist() -> date:
    return now_ist().date()


def _safe_date(y: int, m: int, d: int) -> date | None:
    try:
        return date(y, m, d)
    except ValueError:
        return None


def parse_event_date_range(raw: str | None) -> tuple[date | None, date | None]:
    """Return `(start_date, end_date)` parsed from `event.event_date` (inclusive)."""
    val = (raw or "").strip()
    if not val:
        return None, None

    # ISO single date: "2027-01-30"
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", val):
        d = date.fromisoformat(val)
        return d, d

    # ISO range: "2027-01-30 to 2027-01-31" or "2027-01-30 – 2027-02-01"
    m = re.fullmatch(r"(\d{4}-\d{2}-\d{2})\s*(?:to|–|-)\s*(\d{4}-\d{2}-\d{2})", val, flags=re.I)
    if m:
        s = date.fromisoformat(m.group(1))
        e = date.fromisoformat(m.group(2))
        return (s, e) if e >= s else (e, s)

    # Cross-year: "30 Dec 2026 – 2 Jan 2027"
    m = re.fullmatch(
        r"(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})\s*(?:to|–|-)\s*(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})",
        val,
        flags=re.I,
    )
    if m:
        m1 = _MONTH_MAP.get(m.group(2).lower())
        m2 = _MONTH_MAP.get(m.group(5).lower())
        if m1 and m2:
            s = _safe_date(int(m.group(3)), m1, int(m.group(1)))
            e = _safe_date(int(m.group(6)), m2, int(m.group(4)))
            if s and e:
                return (s, e) if e >= s else (e, s)

    # Cross-month same year: "30 Jan – 1 Feb 2027"
    m = re.fullmatch(
        r"(\d{1,2})\s+([A-Za-z]+)\s*(?:to|–|-)\s*(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})",
        val,
        flags=re.I,
    )
    if m:
        m1 = _MONTH_MAP.get(m.group(2).lower())
        m2 = _MONTH_MAP.get(m.group(4).lower())
        if m1 and m2:
            y = int(m.group(5))
            s = _safe_date(y, m1, int(m.group(1)))
            e = _safe_date(y, m2, int(m.group(3)))
            if s and e:
                return (s, e) if e >= s else (e, s)

    # Same month/year: "30–31 Jan 2027"
    m = re.fullmatch(r"(\d{1,2})\s*(?:to|–|-)\s*(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})", val, flags=re.I)
    if m:
        mo = _MONTH_MAP.get(m.group(3).lower())
        if mo:
            y = int(m.group(4))
            s = _safe_date(y, mo, int(m.group(1)))
            e = _safe_date(y, mo, int(m.group(2)))
            if s and e:
                return (s, e) if e >= s else (e, s)

    # Single human date: "30 Jan 2027" or "30 January, 2027"
    m = re.fullmatch(r"(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})", val, flags=re.I)
    if m:
        mo = _MONTH_MAP.get(m.group(2).lower())
        if mo:
            d = _safe_date(int(m.group(3)), mo, int(m.group(1)))
            return d, d

    return None, None


def parse_boundary_dt(raw: str | None, *, end_of_day: bool) -> datetime | None:
    """Parse YYYY-MM-DD (interpreted in IST) or ISO datetime."""
    val = (raw or "").strip()
    if not val:
        return None
    try:
        if len(val) == 10 and re.fullmatch(r"\d{4}-\d{2}-\d{2}", val):
            suffix = "23:59:59+05:30" if end_of_day else "00:00:00+05:30"
            return datetime.fromisoformat(f"{val}T{suffix}")
        dt = datetime.fromisoformat(val.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=IST)
        return dt
    except ValueError:
        return None


def is_event_completed(event, today: date | None = None) -> bool:
    if bool(getattr(event, "is_archived", False)) or getattr(event, "status", "") == "archived":
        return True
    _, end_d = parse_event_date_range(getattr(event, "event_date", ""))
    if end_d is None:
        return False
    return (today or today_ist()) > end_d


def is_event_started(event, today: date | None = None) -> bool:
    """Returns False strictly when event has a future start_date."""
    start_d, _ = parse_event_date_range(getattr(event, "event_date", ""))
    if start_d is None:
        return True
    return (today or today_ist()) >= start_d


def get_registration_gate(event, now: datetime | None = None) -> tuple[bool, str]:
    """Return `(is_open_now, message_if_closed)` based on flags AND IST dates."""
    ref_now = now or now_ist()
    ref_today = ref_now.astimezone(IST).date()

    if is_event_completed(event, ref_today):
        return False, "This event has already ended."
    if not bool(getattr(event, "registrations_enabled", True)) or getattr(event, "status", "") == "closed":
        return False, "Registrations are closed for this event."

    open_dt = parse_boundary_dt(getattr(event, "reg_open_at", ""), end_of_day=False)
    if open_dt is not None and ref_now < open_dt:
        open_str = open_dt.astimezone(IST).strftime("%d %b %Y")
        return False, f"Registrations open on {open_str}."

    close_dt = parse_boundary_dt(getattr(event, "reg_close_at", ""), end_of_day=True)
    if close_dt is not None and ref_now > close_dt:
        return False, "Registrations are closed for this event."

    return True, ""


def get_event_days(event) -> list[date]:
    """Expand `event.event_date` into ordered IST calendar dates (capped at 31 days)."""
    start_d, end_d = parse_event_date_range(getattr(event, "event_date", ""))
    if start_d is None or end_d is None:
        return []
    span = min((end_d - start_d).days + 1, 31)
    return [start_d + timedelta(days=i) for i in range(max(1, span))]


def get_attendance_gate(event, today: date | None = None) -> tuple[bool, str, str]:
    """Return `(gate_open, gate_state, gate_message)` for event-day QR attendance.

    States:
      - 'open': today is strictly one of the event's scheduled IST dates.
      - 'not_started': today is before Day 1.
      - 'ended': event is archived or today is after Day N (past records remain read-only).
      - 'no_date': event has no parseable date range configured.
    """
    ref_today = today or today_ist()
    if bool(getattr(event, "is_archived", False)) or getattr(event, "status", "") == "archived":
        return False, "ended", "This event is archived — viewing past attendance records (read-only)."

    days = get_event_days(event)
    if not days:
        return False, "no_date", "No valid event date range configured. Set event dates in Manage Events to enable attendance."

    first_day, last_day = days[0], days[-1]
    if ref_today < first_day:
        return False, "not_started", f"Attendance opens on {first_day.strftime('%d %b %Y')}."
    if ref_today > last_day:
        return False, "ended", f"Event ended on {last_day.strftime('%d %b %Y')} — viewing past attendance records (read-only)."

    day_num = days.index(ref_today) + 1
    total_days = len(days)
    return True, "open", f"Day {day_num} of {total_days} is live ({ref_today.strftime('%d %b %Y')})."


def is_feedback_open(event, today: date | None = None) -> bool:
    if bool(getattr(event, "feedback_enabled", False)):
        return True
    return is_event_completed(event, today)


def get_effective_status(event, now: datetime | None = None) -> str:
    ref_now = now or now_ist()
    ref_today = ref_now.astimezone(IST).date()
    raw = str(getattr(event, "status", "upcoming"))
    if is_event_completed(event, ref_today):
        return "archived"
    open_dt = parse_boundary_dt(getattr(event, "reg_open_at", ""), end_of_day=False)
    if open_dt is not None and ref_now < open_dt:
        return "upcoming"
    close_dt = parse_boundary_dt(getattr(event, "reg_close_at", ""), end_of_day=True)
    if close_dt is not None and ref_now > close_dt:
        return "closed"
    return raw
