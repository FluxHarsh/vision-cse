from datetime import datetime
from pydantic import BaseModel, Field


class AttendanceScanRequest(BaseModel):
    qr_token: str = Field(min_length=3, max_length=128)
    event_id: str | None = None


class AttendanceManualRequest(BaseModel):
    registration_id: str = Field(min_length=1, max_length=36)


class AttendanceEntryOut(BaseModel):
    registration_id: str
    registration_code: str
    event_id: str
    event_title: str
    full_name: str
    email: str
    phone: str
    qr_token: str
    is_present: bool
    method: str | None = None
    marked_by_name: str | None = None
    marked_at: datetime | None = None


class AttendanceActionResponse(BaseModel):
    message: str
    entry: AttendanceEntryOut


class AttendanceSummaryResponse(BaseModel):
    total_confirmed: int
    present_count: int
    absent_count: int
    attendance_rate_pct: int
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
    marked_at: datetime | None = None
    marked_by_name: str | None = None
