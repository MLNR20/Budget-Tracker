from datetime import datetime

from pydantic import BaseModel, ConfigDict


class Access(BaseModel):
    """What the signed-in user may open."""

    is_admin: bool


class RoleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: str
    date_created: datetime
    is_active: bool


class AccountResponse(BaseModel):
    """An account as an administrator sees it. Never includes the password hash."""

    id: int
    first_name: str
    last_name: str
    email: str
    role: str | None  # None when the account's role has been deleted
    date_created: datetime
    is_active: bool
