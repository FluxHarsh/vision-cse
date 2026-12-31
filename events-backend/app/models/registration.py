import uuid
from datetime import datetime, timezone
from sqlalchemy import JSON, Boolean, CheckConstraint, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class Coupon(Base):
    __tablename__ = "coupons"
    __table_args__ = (
        UniqueConstraint("event_id", "code", name="uq_coupon_event_code"),
        CheckConstraint("discount_type IN ('percentage', 'fixed')", name="ck_coupons_type"),
        CheckConstraint("discount_value > 0", name="ck_coupons_value_pos"),
        CheckConstraint("usage_limit >= 1", name="ck_coupons_limit_pos"),
        CheckConstraint("used_count >= 0", name="ck_coupons_used_nonneg"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    event_id: Mapped[str] = mapped_column(String(36), ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True)
    code: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    discount_type: Mapped[str] = mapped_column(String(20), nullable=False)  # 'percentage' | 'fixed'
    discount_value: Mapped[int] = mapped_column(Integer, nullable=False)
    max_discount_inr: Mapped[int] = mapped_column(Integer, default=0, nullable=False)  # 0 = uncapped for %
    usage_limit: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    used_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    valid_from: Mapped[str] = mapped_column(String(40), default="", nullable=False)
    valid_until: Mapped[str] = mapped_column(String(40), default="", nullable=False)
    rule_note: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    tier_key: Mapped[str | None] = mapped_column(String(40), nullable=True)
    qr_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    tier_qr_filenames: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_by: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)


class Registration(Base):
    __tablename__ = "registrations"
    __table_args__ = (
        UniqueConstraint("event_id", "email", name="uq_registration_event_email"),
        CheckConstraint("status IN ('under_review', 'confirmed', 'rejected', 'cancelled')", name="ck_reg_status"),
        CheckConstraint("participant_type IN ('manit', 'outside')", name="ck_reg_participant_type"),
        CheckConstraint("final_amount_inr >= 0", name="ck_reg_amount_nonneg"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    registration_code: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    event_id: Mapped[str] = mapped_column(String(36), ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)

    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    phone: Mapped[str] = mapped_column(String(30), default="", nullable=False)
    participant_type: Mapped[str] = mapped_column(String(16), default="outside", nullable=False, index=True)  # 'manit' | 'outside'
    scholar_number: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    is_manit_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    registration_mode: Mapped[str] = mapped_column(String(20), default="individual", nullable=False)
    tier_key: Mapped[str | None] = mapped_column(String(40), nullable=True)
    team_size: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    team_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    team_members: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    custom_answers: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)

    coupon_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("coupons.id", ondelete="SET NULL"), nullable=True)
    coupon_code: Mapped[str | None] = mapped_column(String(40), nullable=True)
    base_amount_inr: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    discount_amount_inr: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    final_amount_inr: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    status: Mapped[str] = mapped_column(String(24), default="under_review", nullable=False, index=True)
    qr_token: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)

    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)


class PaymentSubmission(Base):
    """Screenshot-only manual UPI verification submission (NO UTR column)."""

    __tablename__ = "payment_submissions"
    __table_args__ = (
        CheckConstraint("status IN ('submitted', 'approved', 'rejected')", name="ck_payment_status"),
        CheckConstraint("amount_inr >= 0", name="ck_payment_amount_nonneg"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    registration_id: Mapped[str] = mapped_column(String(36), ForeignKey("registrations.id", ondelete="CASCADE"), nullable=False, index=True)
    event_id: Mapped[str] = mapped_column(String(36), ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True)
    amount_inr: Mapped[int] = mapped_column(Integer, nullable=False)
    screenshot_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    original_filename: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    attempt_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="submitted", nullable=False, index=True)
    rejection_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    verified_by_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    verified_by_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)


class EmailLog(Base):
    """Audit log of sent emails (plaintext passwords are NEVER stored here)."""

    __tablename__ = "email_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    event_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    recipient_email: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    email_type: Mapped[str] = mapped_column(String(64), nullable=False)
    subject: Mapped[str] = mapped_column(String(255), nullable=False)
    delivery_mode: Mapped[str] = mapped_column(String(24), default="console_dev", nullable=False)  # smtp | console_dev | failed
    error_message: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)


class ManitEmailVerification(Base):
    """Single-use OTP + magic-link verification challenge for @stu.manit.ac.in students.

    Raw OTPs, magic link tokens, and proof tokens are NEVER stored in plaintext.
    """

    __tablename__ = "manit_email_verifications"
    __table_args__ = (
        CheckConstraint("attempts >= 0", name="ck_manit_verif_attempts_nonneg"),
        CheckConstraint("max_attempts >= 1", name="ck_manit_verif_max_attempts_pos"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    event_id: Mapped[str] = mapped_column(String(36), ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True)
    scholar_number: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    email: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    otp_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    link_token_hash: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    proof_token_hash: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True, index=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_attempts: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    proof_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ip_address: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
