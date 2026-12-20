import uuid
from datetime import datetime, timezone
from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class AttendanceRecord(Base):
    """Attendance record with hard UNIQUE(event_id, registration_id) duplicate protection."""

    __tablename__ = "attendance_records"
    __table_args__ = (
        UniqueConstraint("event_id", "registration_id", name="uq_attendance_event_reg"),
        CheckConstraint("method IN ('qr', 'manual')", name="ck_attendance_method"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    event_id: Mapped[str] = mapped_column(String(36), ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True)
    registration_id: Mapped[str] = mapped_column(String(36), ForeignKey("registrations.id", ondelete="CASCADE"), nullable=False, index=True)
    method: Mapped[str] = mapped_column(String(16), default="qr", nullable=False)  # 'qr' | 'manual'
    marked_by_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    marked_by_name: Mapped[str] = mapped_column(String(120), default="Staff", nullable=False)
    marked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
