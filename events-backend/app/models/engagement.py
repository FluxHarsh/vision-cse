import uuid
from datetime import datetime, timezone
from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class FeedbackResponse(Base):
    """Stores ratings & comments. When `is_anonymous` is True, `participant_name` is NULL
    and there is NO FK to users/registrations so responses are structurally unlinkable.
    """

    __tablename__ = "feedback_responses"
    __table_args__ = (
        CheckConstraint("overall_rating BETWEEN 1 AND 5", name="ck_fb_overall"),
        CheckConstraint("speaker_rating BETWEEN 1 AND 5", name="ck_fb_speaker"),
        CheckConstraint("content_rating BETWEEN 1 AND 5", name="ck_fb_content"),
        CheckConstraint("organization_rating BETWEEN 1 AND 5", name="ck_fb_org"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    event_id: Mapped[str] = mapped_column(String(36), ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True)
    is_anonymous: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    participant_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    overall_rating: Mapped[int] = mapped_column(Integer, nullable=False)
    speaker_rating: Mapped[int] = mapped_column(Integer, nullable=False)
    content_rating: Mapped[int] = mapped_column(Integer, nullable=False)
    organization_rating: Mapped[int] = mapped_column(Integer, nullable=False)
    comments: Mapped[str] = mapped_column(Text, default="", nullable=False)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)


class FeedbackSubmissionLock(Base):
    """Separate eligibility lock preventing duplicate feedback even in anonymous mode."""

    __tablename__ = "feedback_submission_locks"
    __table_args__ = (
        UniqueConstraint("event_id", "registration_id", name="uq_fb_lock_event_reg"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    event_id: Mapped[str] = mapped_column(String(36), ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True)
    registration_id: Mapped[str] = mapped_column(String(36), ForeignKey("registrations.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)


class GalleryItem(Base):
    """Photos, uploaded videos, or external video links grouped into albums per event."""

    __tablename__ = "gallery_items"
    __table_args__ = (
        CheckConstraint("media_type IN ('photo', 'video_upload', 'video_link')", name="ck_gallery_media_type"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    event_id: Mapped[str] = mapped_column(String(36), ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True)
    album: Mapped[str] = mapped_column(String(120), default="General", nullable=False, index=True)
    media_type: Mapped[str] = mapped_column(String(20), nullable=False)  # 'photo' | 'video_upload' | 'video_link'
    stored_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    original_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    external_url: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    caption: Mapped[str] = mapped_column(String(400), default="", nullable=False)
    is_published: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    created_by_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)


class EventAnnouncement(Base):
    """Event announcements shown on public/participant views and optionally emailed via Resend."""

    __tablename__ = "event_announcements"
    __table_args__ = (
        CheckConstraint("audience IN ('all', 'confirmed', 'pending', 'attended')", name="ck_ann_audience"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    event_id: Mapped[str] = mapped_column(String(36), ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    audience: Mapped[str] = mapped_column(String(20), default="confirmed", nullable=False)
    is_published: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False, index=True)
    emailed_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_by_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_by_name: Mapped[str] = mapped_column(String(120), default="Admin", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
