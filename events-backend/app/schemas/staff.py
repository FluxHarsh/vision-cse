from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, EmailStr, Field

StaffRole = Literal["superadmin", "admin", "moderator"]
ManageableStaffRole = Literal["admin", "moderator"]


class StaffCreateRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    role: ManageableStaffRole
    password: str = Field(min_length=8, max_length=128)


class StaffUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    role: ManageableStaffRole | None = None
    is_active: bool | None = None


class StaffResetPasswordRequest(BaseModel):
    new_password: str = Field(min_length=8, max_length=128)


class StaffMemberOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    full_name: str
    email: EmailStr
    role: str
    is_active: bool
    created_at: datetime
    updated_at: datetime
