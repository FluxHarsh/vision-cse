import uuid
from datetime import datetime, timezone
from sqlalchemy import JSON, Boolean, CheckConstraint, DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class Event(Base):
    """Full Event entity supporting single-active-event, Admin-only UPI QR upload,
    custom registration form fields, coordinators, and capacity/state settings.
    """

    __tablename__ = "events"
    __table_args__ = (
        CheckConstraint(
            "status IN ('upcoming', 'open', 'closing_soon', 'closed', 'archived')",
            name="ck_events_status",
        ),
        CheckConstraint(
            "registration_mode IN ('individual', 'team')",
            name="ck_events_reg_mode",
        ),
        CheckConstraint("fee_inr >= 0", name="ck_events_fee_nonneg"),
        CheckConstraint("team_fee_inr >= 0", name="ck_events_team_fee_nonneg"),
        CheckConstraint("max_capacity >= 0", name="ck_events_capacity_nonneg"),
        CheckConstraint("manit_capacity >= 0", name="ck_events_manit_capacity_nonneg"),
        CheckConstraint("outside_capacity >= 0", name="ck_events_outside_capacity_nonneg"),
        CheckConstraint("manit_fee_inr >= 0", name="ck_events_manit_fee_nonneg"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    summary: Mapped[str] = mapped_column(String(400), default="", nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    banner_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)

    venue: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    event_date: Mapped[str] = mapped_column(String(40), default="", nullable=False)
    event_time: Mapped[str] = mapped_column(String(80), default="", nullable=False)
    reg_open_at: Mapped[str] = mapped_column(String(40), default="", nullable=False)
    reg_close_at: Mapped[str] = mapped_column(String(40), default="", nullable=False)

    max_capacity: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    manit_capacity: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    outside_capacity: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_paid: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    fee_inr: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    team_registration_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    team_fee_inr: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    free_for_manit: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    manit_is_paid: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    manit_fee_inr: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    manit_upi_id: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    manit_upi_qr_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    registration_mode: Mapped[str] = mapped_column(String(20), default="individual", nullable=False)
    max_team_size: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    upi_id: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    upi_qr_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    registration_tiers: Mapped[list] = mapped_column(JSON, default=list, nullable=False)

    coordinators: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    custom_fields: Mapped[list] = mapped_column(JSON, default=list, nullable=False)

    status: Mapped[str] = mapped_column(String(24), default="upcoming", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    is_published: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    registrations_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    allow_cancellation: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    allow_payment_resubmit: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    feedback_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    created_by: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now, nullable=False)
