from uuid import UUID
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class Access(BaseModel):
    """What the signed-in user may open and do."""

    is_admin: bool
    role: str | None  # None when the user's role has been deleted
    permissions: dict[str, list[str]]  # page key -> actions; a page not listed can't be opened


class RoleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    description: str
    date_created: datetime
    is_active: bool


class RoleOption(BaseModel):
    """A role that can be assigned, for dropdowns."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str


class RoleCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=50)
    description: str = Field(min_length=1, max_length=255)


class RoleUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=50)
    description: str | None = Field(default=None, min_length=1, max_length=255)


class RolePermission(BaseModel):
    """One row of a role's permission grid."""

    page: str
    name: str
    actions: list[str]  # what can be granted on this page
    granted: list[str]
    page_active: bool


class RolePermissionsUpdate(BaseModel):
    permissions: dict[str, list[str]]  # page key -> actions granted


class AccountResponse(BaseModel):
    """An account as an administrator sees it. Never includes the password hash."""

    id: UUID
    first_name: str
    last_name: str
    email: str
    role: str | None  # None when the account's role has been deleted
    date_created: datetime
    is_active: bool


class AccountCreate(BaseModel):
    first_name: str = Field(min_length=1, max_length=50)
    last_name: str = Field(min_length=1, max_length=50)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    role_id: UUID


class AccountUpdate(BaseModel):
    """An administrator can't set the password of an existing account: the owner resets it."""

    model_config = ConfigDict(extra="forbid")

    first_name: str | None = Field(default=None, min_length=1, max_length=50)
    last_name: str | None = Field(default=None, min_length=1, max_length=50)
    email: EmailStr | None = None
    role_id: UUID | None = None


class PageResponse(BaseModel):
    id: UUID
    key: str
    name: str
    locked: bool  # can't be deleted
    is_active: bool
    visits: int
    last_opened: datetime | None


class UserRoleResponse(BaseModel):
    """The role an account was given."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    role_id: UUID
    date_created: datetime
    date_updated: datetime
    is_active: bool


class RolePagePermissionResponse(BaseModel):
    """One stored permission row. `RolePermission` is the grid built from these."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    role_id: UUID
    page_id: UUID
    can_view: bool
    can_create: bool
    can_edit: bool
    can_delete: bool
    date_created: datetime
    date_updated: datetime
    is_active: bool


class PageVisitResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    page_id: UUID
    allowed: bool
    date_created: datetime  # when the page was opened
    date_updated: datetime
    is_active: bool
