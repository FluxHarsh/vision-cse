from datetime import datetime
from pydantic import BaseModel, Field


class ResourceOut(BaseModel):
    id: str
    event_id: str
    event_title: str
    title: str
    description: str
    category: str
    resource_kind: str
    original_filename: str | None
    file_size_bytes: int
    external_url: str | None
    download_url: str | None
    confirmed_only: bool
    available_from: str
    available_until: str
    is_available_now: bool
    accessible: bool = True
    created_by_name: str
    created_at: datetime


class ResourceLinkCreateRequest(BaseModel):
    event_id: str = Field(min_length=1, max_length=36)
    title: str = Field(min_length=2, max_length=200)
    description: str = Field(default="", max_length=2000)
    category: str = Field(default="External Link", max_length=60)
    external_url: str = Field(min_length=8, max_length=1000)
    confirmed_only: bool = True
    available_from: str = Field(default="", max_length=40)
    available_until: str = Field(default="", max_length=40)
    notify_confirmed: bool = False
