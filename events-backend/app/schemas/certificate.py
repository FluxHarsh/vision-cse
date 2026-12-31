from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field

FontStyle = Literal["sans", "serif", "bold"]
TextAlign = Literal["center", "left"]


class NameLayoutSchema(BaseModel):
    """Percentage-based placement for the participant's NAME ONLY on the Canva template."""

    x_pct: float = Field(default=50.0, ge=0.0, le=100.0)
    y_pct: float = Field(default=52.0, ge=0.0, le=100.0)
    font_size_pct: float = Field(default=4.5, ge=1.0, le=15.0)  # % of image width
    font_color: str = Field(default="#0f172a", pattern=r"^#[0-9a-fA-F]{6}$")
    font_style: FontStyle = "serif"
    align: TextAlign = "center"
    max_width_pct: float = Field(default=78.0, ge=20.0, le=96.0)


class CertificateTemplateOut(BaseModel):
    id: str
    event_id: str
    original_filename: str
    preview_url: str
    image_width: int
    image_height: int
    layout: NameLayoutSchema
    updated_at: datetime


class CertificateOut(BaseModel):
    id: str
    event_id: str
    event_title: str
    registration_id: str
    participant_name: str
    participant_email: str
    download_url: str
    issued_at: datetime


class CertificateGenerateRequest(BaseModel):
    event_id: str
    regenerate_existing: bool = False
    notify_by_email: bool = False
    require_all_days: bool = False


class CertificateGenerateResponse(BaseModel):
    message: str
    generated_count: int
    skipped_count: int
    total_eligible: int


class AdminCertificateOverview(BaseModel):
    event_id: str
    template: CertificateTemplateOut | None
    eligible_count: int
    eligible_any_day_count: int = 0
    eligible_all_days_count: int = 0
    total_event_days: int = 0
    certificates: list[CertificateOut]
