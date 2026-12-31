from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, EmailStr, Field

DiscountType = Literal["percentage", "fixed"]


class CouponCreateRequest(BaseModel):
    event_id: str = Field(min_length=1, max_length=36)
    code: str = Field(min_length=2, max_length=40)
    discount_type: DiscountType
    discount_value: int = Field(ge=1, le=1000000)
    max_discount_inr: int = Field(default=0, ge=0, le=1000000)
    usage_limit: int = Field(default=50, ge=1, le=100000)
    valid_from: str = Field(default="", max_length=40)
    valid_until: str = Field(default="", max_length=40)
    rule_note: str = Field(default="", max_length=255)
    tier_key: str | None = Field(default=None, max_length=40)
    is_active: bool = True


class CouponUpdateRequest(BaseModel):
    discount_value: int | None = Field(default=None, ge=1, le=1000000)
    max_discount_inr: int | None = Field(default=None, ge=0, le=1000000)
    usage_limit: int | None = Field(default=None, ge=1, le=100000)
    valid_from: str | None = Field(default=None, max_length=40)
    valid_until: str | None = Field(default=None, max_length=40)
    rule_note: str | None = Field(default=None, max_length=255)
    tier_key: str | None = Field(default=None, max_length=40)
    is_active: bool | None = None


class CouponOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    event_id: str
    event_title: str = ""
    code: str
    discount_type: str
    discount_value: int
    max_discount_inr: int
    usage_limit: int
    used_count: int
    valid_from: str
    valid_until: str
    rule_note: str
    tier_key: str | None = None
    tier_label: str = "All Tiers"
    qr_url: str | None = None
    tier_qr_urls: dict[str, str] = Field(default_factory=dict)
    is_active: bool
    created_at: datetime


class CouponValidateRequest(BaseModel):
    event_id: str
    code: str
    registration_type: Literal["individual", "team"] = "individual"
    tier_key: str | None = None


class CouponValidateResponse(BaseModel):
    valid: bool
    code: str | None = None
    tier_key: str | None = None
    base_amount_inr: int
    discount_amount_inr: int
    final_amount_inr: int
    qr_url: str | None = None
    upi_id: str = ""
    message: str


class PaymentOut(BaseModel):
    id: str
    registration_id: str
    registration_code: str
    event_id: str
    event_title: str
    participant_name: str
    participant_email: str
    amount_inr: int
    screenshot_url: str
    original_filename: str
    attempt_number: int
    status: str
    rejection_reason: str
    verified_by_name: str | None
    verified_at: datetime | None
    created_at: datetime


class PaymentRejectRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=1000)


class PaymentActionResponse(BaseModel):
    message: str
    payment: PaymentOut
    email_delivery_mode: str = "console_dev"


class PaymentSummaryResponse(BaseModel):
    pending_count: int
    approved_count: int
    rejected_count: int
    verified_collections_inr: int
    payments: list[PaymentOut]


class RegistrationOut(BaseModel):
    id: str
    registration_code: str
    event_id: str
    event_title: str
    user_id: str | None
    full_name: str
    email: EmailStr
    phone: str
    participant_type: str = "outside"
    scholar_number: str | None = None
    is_manit_verified: bool = False
    email_verified_at: datetime | None = None
    registration_mode: str
    tier_key: str | None = None
    team_size: int = 1
    team_name: str | None
    team_members: list[dict]
    custom_answers: dict
    coupon_code: str | None
    base_amount_inr: int
    discount_amount_inr: int
    final_amount_inr: int
    status: str
    qr_token: str
    latest_payment_status: str | None = None
    latest_rejection_reason: str = ""
    confirmed_at: datetime | None
    cancelled_at: datetime | None
    created_at: datetime


class PublicStatusLookupResponse(BaseModel):
    registration_id: str
    registration_code: str
    event_id: str
    event_title: str
    full_name: str
    email: str
    final_amount_inr: int
    status: str
    allow_payment_resubmit: bool
    latest_payment_status: str | None = None
    latest_rejection_reason: str = ""
    latest_attempt: int = 0
    upi_id: str = ""
    upi_qr_url: str | None = None


# ==================== MANIT FREE REGISTRATION VERIFICATION ====================
class ManitVerificationRequest(BaseModel):
    scholar_number: str = Field(default="", max_length=255)
    email: str = Field(default="", max_length=255)


class ManitVerificationRequestResponse(BaseModel):
    message: str
    email: str
    scholar_number: str
    expires_in_seconds: int
    resend_after_seconds: int
    delivery_mode: str = "console_dev"


class ManitVerifyOtpRequest(BaseModel):
    scholar_number: str = Field(default="", max_length=255)
    email: str = Field(default="", max_length=255)
    otp: str = Field(min_length=6, max_length=6, pattern=r"^[0-9]{6}$")


class ManitVerifyLinkRequest(BaseModel):
    token: str = Field(min_length=16, max_length=256)


class ManitVerificationConfirmedResponse(BaseModel):
    message: str
    verification_token: str
    email: str
    scholar_number: str
    expires_in_seconds: int
    manit_is_paid: bool = False
    manit_fee_inr: int = 0
    manit_upi_id: str = ""
    manit_upi_qr_url: str | None = None


class ManitRegisterRequest(BaseModel):
    verification_token: str = Field(min_length=16, max_length=256)
    full_name: str = Field(min_length=2, max_length=120)
    phone: str = Field(default="", max_length=30)
    team_name: str = Field(default="", max_length=120)
    team_members: list[dict] = Field(default_factory=list)
    custom_answers: dict = Field(default_factory=dict)


class ManitRegisterResponse(BaseModel):
    message: str
    registration_code: str
    status: str
    final_amount_inr: int
    participant_type: str
    scholar_number: str
    email: str
    qr_token: str
