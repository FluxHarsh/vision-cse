from datetime import datetime
from pydantic import BaseModel, ConfigDict, EmailStr, Field


class StaffSummaryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    full_name: str
    email: EmailStr
    role: str
    is_active: bool


class TeamTaskCreateRequest(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    instructions: str = Field(default="", max_length=2000)


class TeamTaskOut(BaseModel):
    id: str
    team_id: str
    title: str
    instructions: str
    assigned_by: str | None
    created_at: datetime


class TeamCreateRequest(BaseModel):
    event_id: str = Field(min_length=1, max_length=36)
    name: str = Field(min_length=2, max_length=120)
    work_description: str = Field(default="", max_length=2000)
    leader_id: str = Field(min_length=1, max_length=36)
    member_ids: list[str] = Field(default_factory=list)


class TeamUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    work_description: str | None = Field(default=None, max_length=2000)
    leader_id: str | None = Field(default=None, min_length=1, max_length=36)


class TeamMembersUpdateRequest(BaseModel):
    member_ids: list[str] = Field(default_factory=list)


class TeamOut(BaseModel):
    id: str
    event_id: str
    event_title: str
    name: str
    work_description: str
    leader: StaffSummaryOut
    members: list[StaffSummaryOut]
    tasks: list[TeamTaskOut]
    created_at: datetime
