import uuid
from datetime import datetime, timezone
from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class EventResource(Base):
    """Uploaded files (PDF/PPT/DOC/ZIP/code) or external links attached to an event."""

    __tablename__ = "event_resources"
    __table_args__ = (
        CheckConstraint("resource_kind IN ('file', 'link')", name="ck_resource_kind"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    event_id: Mapped[str] = mapped_column(String(36), ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    category: Mapped[str] = mapped_column(String(60), default="Documents", nullable=False)
    resource_kind: Mapped[str] = mapped_column(String(16), nullable=False)  # 'file' | 'link'

    stored_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    original_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    file_size_bytes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    external_url: Mapped[str | None] = mapped_column(String(1000), nullable=True)

    confirmed_only: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    available_from: Mapped[str] = mapped_column(String(40), default="", nullable=False)
    available_until: Mapped[str] = mapped_column(String(40), default="", nullable=False)

    created_by_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_by_name: Mapped[str] = mapped_column(String(120), default="Staff", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
