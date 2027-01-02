from datetime import datetime
from pydantic import BaseModel, Field


class EventDayOut(BaseModel):
    day_number: int
    date: str  # YYYY-MM-DD (IST)
    label: str  # e.g. "Day 1 (30 Jan)"


class AttendanceScanRequest(BaseModel):
    qr_token: str = Field(min_length=3, max_length=128)
    event_id: str | None = None
    date: str | None = None


class AttendanceManualRequest(BaseModel):
    registration_id: str = Field(min_length=1, max_length=36)
    date: str | None = None


class AttendanceEntryOut(BaseModel):
    registration_id: str
    registration_code: str
    event_id: str
    event_title: str
    full_name: str
    email: str
    phone: str
    participant_type: str = "outside"
    scholar_number: str | None = None
    qr_token: str
    is_present: bool
    attendance_date: str | None = None
    method: str | None = None
    marked_by_name: str | None = None
    marked_at: datetime | None = None
    days_attended: list[str] = Field(default_factory=list)
    days_present_count: int = 0
    total_event_days: int = 0
    attended_all_days: bool = False


class AttendanceActionResponse(BaseModel):
    message: str
    entry: AttendanceEntryOut


class AttendanceSummaryResponse(BaseModel):
    event_id: str | None = None
    event_title: str = ""
    event_days: list[EventDayOut] = Field(default_factory=list)
    selected_date: str = "all"
    today_date: str = ""
    gate_open: bool = False
    gate_state: str = "no_date"
    gate_message: str = ""
    total_confirmed: int
    present_count: int
    absent_count: int
    attendance_rate_pct: int
    manit_count: int = 0
    outside_count: int = 0
    all_days_present_count: int = 0
    records: list[AttendanceEntryOut]


class UserPassOut(BaseModel):
    registration_id: str
    registration_code: str
    event_id: str
    event_title: str
    event_date: str
    event_time: str
    venue: str
    status: str
    qr_token: str
    is_present: bool
    days_attended: list[str] = Field(default_factory=list)
    total_event_days: int = 0
    marked_at: datetime | None = None
    marked_by_name: str | None = None
