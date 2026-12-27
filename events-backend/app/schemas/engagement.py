from datetime import datetime
from pydantic import BaseModel, Field


class FeedbackSubmitRequest(BaseModel):
    registration_id: str = Field(min_length=1, max_length=36)
    is_anonymous: bool = True
    overall_rating: int = Field(ge=1, le=5)
    speaker_rating: int = Field(ge=1, le=5)
    content_rating: int = Field(ge=1, le=5)
    organization_rating: int = Field(ge=1, le=5)
    comments: str = Field(default="", max_length=4000)


class FeedbackEligibilityOut(BaseModel):
    registration_id: str
    event_id: str
    event_title: str
    already_submitted: bool
    can_submit: bool
    feedback_open: bool = False
    blocked_reason: str = ""


class FeedbackItemOut(BaseModel):
    id: str
    event_id: str
    event_title: str
    is_anonymous: bool
    participant_name: str | None
    overall_rating: int
    speaker_rating: int
    content_rating: int
    organization_rating: int
    comments: str
    submitted_at: datetime


class FeedbackAnalyticsOut(BaseModel):
    total_responses: int
    avg_overall: float
    avg_speaker: float
    avg_content: float
    avg_organization: float
    overall_distribution: dict[str, int]
    responses: list[FeedbackItemOut]


class GalleryLinkCreateRequest(BaseModel):
    event_id: str = Field(min_length=1, max_length=36)
    album: str = Field(default="General", min_length=1, max_length=120)
    external_url: str = Field(min_length=8, max_length=1000)
    caption: str = Field(default="", max_length=400)
    is_published: bool = False


class GalleryUpdateRequest(BaseModel):
    album: str | None = Field(default=None, min_length=1, max_length=120)
    caption: str | None = Field(default=None, max_length=400)
    is_published: bool | None = None


class GalleryItemOut(BaseModel):
    id: str
    event_id: str
    event_title: str
    album: str
    media_type: str
    media_url: str | None
    external_url: str | None
    caption: str
    is_published: bool
    created_at: datetime
