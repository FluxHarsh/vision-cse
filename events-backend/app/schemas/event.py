from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field, model_validator

EventStatus = Literal["upcoming", "open", "closing_soon", "closed", "archived"]
RegMode = Literal["individual", "team"]
FieldType = Literal["text", "email", "number", "url", "select", "checkbox", "textarea"]


class CustomFieldSchema(BaseModel):
    audience: Literal["all", "manit", "outside"] = "all"
    key: str = Field(min_length=1, max_length=64, pattern=r"^[a-z0-9_]+$")
    label: str = Field(min_length=1, max_length=120)
    type: FieldType = "text"
    required: bool = False
    options: list[str] = Field(default_factory=list)


class RegistrationTierIn(BaseModel):
    key: str | None = Field(default=None, max_length=40)
    label: str = Field(default="", max_length=80)
    team_size: int = Field(ge=1, le=20)
    fee_inr: int = Field(default=0, ge=0, le=1000000)
    upi_id: str = Field(default="", max_length=120)


class RegistrationTierOut(BaseModel):
    key: str
    label: str
    team_size: int
    fee_inr: int
    upi_id: str = ""
    qr_url: str | None = None


class EventCreateRequest(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    summary: str = Field(default="", max_length=400)
    description: str = Field(default="", max_length=10000)
    venue: str = Field(default="", max_length=200)
    event_date: str = Field(default="", max_length=40)
    event_time: str = Field(default="", max_length=80)
    reg_open_at: str = Field(default="", max_length=40)
    reg_close_at: str = Field(default="", max_length=40)

    max_capacity: int = Field(default=0, ge=0, le=100000)
    manit_capacity: int = Field(default=0, ge=0, le=100000)
    outside_capacity: int = Field(default=0, ge=0, le=100000)
    is_paid: bool = False
    fee_inr: int = Field(default=0, ge=0, le=1000000)
    team_registration_enabled: bool = False
    team_fee_inr: int = Field(default=0, ge=0, le=1000000)
    free_for_manit: bool = True
    manit_is_paid: bool = False
    manit_fee_inr: int = Field(default=0, ge=0, le=1000000)
    manit_upi_id: str = Field(default="", max_length=120)
    registration_mode: RegMode = "individual"
    max_team_size: int = Field(default=1, ge=1, le=20)
    registration_tiers: list[RegistrationTierIn] = Field(default_factory=list)

    upi_id: str = Field(default="", max_length=120)
    coordinators: list[str] = Field(default_factory=list)
    custom_fields: list[CustomFieldSchema] = Field(default_factory=list)

    status: EventStatus = "upcoming"
    is_active: bool = False
    is_published: bool = True
    registrations_enabled: bool = True
    allow_cancellation: bool = True
    allow_payment_resubmit: bool = True
    feedback_enabled: bool = False

    @model_validator(mode="after")
    def _normalize_payment_and_team(self):
        if not self.is_paid:
            self.fee_inr = 0
            self.team_fee_inr = 0
        if not self.manit_is_paid:
            self.manit_fee_inr = 0
        if self.team_registration_enabled:
            if self.max_team_size < 2:
                self.max_team_size = 3
        elif self.registration_mode == "individual":
            self.max_team_size = 1
            self.team_fee_inr = 0
        elif self.max_team_size < 2:
            self.max_team_size = 2
        return self


class EventUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=200)
    summary: str | None = Field(default=None, max_length=400)
    description: str | None = Field(default=None, max_length=10000)
    venue: str | None = Field(default=None, max_length=200)
    event_date: str | None = Field(default=None, max_length=40)
    event_time: str | None = Field(default=None, max_length=80)
    reg_open_at: str | None = Field(default=None, max_length=40)
    reg_close_at: str | None = Field(default=None, max_length=40)

    max_capacity: int | None = Field(default=None, ge=0, le=100000)
    manit_capacity: int | None = Field(default=None, ge=0, le=100000)
    outside_capacity: int | None = Field(default=None, ge=0, le=100000)
    is_paid: bool | None = None
    fee_inr: int | None = Field(default=None, ge=0, le=1000000)
    team_registration_enabled: bool | None = None
    team_fee_inr: int | None = Field(default=None, ge=0, le=1000000)
    free_for_manit: bool | None = None
    manit_is_paid: bool | None = None
    manit_fee_inr: int | None = Field(default=None, ge=0, le=1000000)
    manit_upi_id: str | None = Field(default=None, max_length=120)
    registration_mode: RegMode | None = None
    max_team_size: int | None = Field(default=None, ge=1, le=20)
    registration_tiers: list[RegistrationTierIn] | None = None

    upi_id: str | None = Field(default=None, max_length=120)
    coordinators: list[str] | None = None
    custom_fields: list[CustomFieldSchema] | None = None

    status: EventStatus | None = None
    is_active: bool | None = None
    is_published: bool | None = None
    is_archived: bool | None = None
    registrations_enabled: bool | None = None
    allow_cancellation: bool | None = None
    allow_payment_resubmit: bool | None = None
    feedback_enabled: bool | None = None


class EventOut(BaseModel):
    id: str
    title: str
    summary: str
    description: str
    banner_url: str | None
    venue: str
    event_date: str
    event_time: str
    reg_open_at: str
    reg_close_at: str
    max_capacity: int
    manit_capacity: int = 0
    outside_capacity: int = 0
    is_paid: bool
    fee_inr: int
    team_registration_enabled: bool = False
    team_fee_inr: int = 0
    free_for_manit: bool = True
    manit_is_paid: bool = False
    manit_fee_inr: int = 0
    manit_upi_id: str = ""
    manit_upi_qr_url: str | None = None
    manit_register_path: str = ""
    registration_mode: str
    max_team_size: int
    registration_tiers: list[RegistrationTierOut] = Field(default_factory=list)
    upi_id: str
    upi_qr_url: str | None
    coordinators: list[str]
    custom_fields: list[CustomFieldSchema]
    status: str
    is_active: bool
    is_published: bool
    is_archived: bool
    registrations_enabled: bool
    allow_cancellation: bool
    allow_payment_resubmit: bool
    feedback_enabled: bool = False
    is_completed: bool = False
    is_started: bool = True
    is_reg_open: bool = True
    reg_status_message: str = ""
    created_at: datetime
    updated_at: datetime


class PublicEventCardOut(BaseModel):
    id: str
    title: str
    summary: str
    banner_url: str | None
    venue: str
    event_date: str
    event_time: str
    is_paid: bool
    fee_inr: int
    team_registration_enabled: bool = False
    team_fee_inr: int = 0
    free_for_manit: bool = True
    manit_is_paid: bool = False
    manit_fee_inr: int = 0
    manit_upi_id: str = ""
    manit_upi_qr_url: str | None = None
    manit_register_path: str = ""
    registration_mode: str
    max_team_size: int = 1
    registration_tiers: list[RegistrationTierOut] = Field(default_factory=list)
    status: str
    is_active: bool
    is_archived: bool
    reg_open_at: str = ""
    reg_close_at: str = ""
    feedback_enabled: bool = False
    is_completed: bool = False
    is_started: bool = True
    is_reg_open: bool = True
    reg_status_message: str = ""


class PublicEventsResponse(BaseModel):
    upcoming: list[PublicEventCardOut]
    past: list[PublicEventCardOut]
