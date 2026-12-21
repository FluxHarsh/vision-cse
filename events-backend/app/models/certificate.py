import uuid
from datetime import datetime, timezone
from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class CertificateTemplate(Base):
    """Per-event Canva template (PNG/JPG/WEBP or PDF rendered to preview PNG) + name layout."""

    __tablename__ = "certificate_templates"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    event_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("events.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
        index=True,
    )
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    preview_png_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    image_width: Mapped[int] = mapped_column(Integer, default=1920, nullable=False)
    image_height: Mapped[int] = mapped_column(Integer, default=1080, nullable=False)
    # Percentage-based placement for NAME ONLY
    layout_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    uploaded_by_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now, nullable=False)


class Certificate(Base):
    """Generated certificate PDF containing ONLY the Canva design + participant name."""

    __tablename__ = "certificates"
    __table_args__ = (
        UniqueConstraint("event_id", "registration_id", name="uq_cert_event_reg"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    event_id: Mapped[str] = mapped_column(String(36), ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True)
    registration_id: Mapped[str] = mapped_column(String(36), ForeignKey("registrations.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    participant_name: Mapped[str] = mapped_column(String(160), nullable=False)
    participant_email: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    pdf_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    issued_by_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
