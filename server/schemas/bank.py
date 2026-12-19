from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

ICON_PATTERN = r"^[a-z0-9-]{1,50}$"


def _clean_name(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not value:
        raise ValueError("Name can't be blank")
    return value


class BankCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    icon: str = Field(default="bank", pattern=ICON_PATTERN)

    _clean_name = field_validator("name")(_clean_name)


class BankUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    icon: str | None = Field(default=None, pattern=ICON_PATTERN)

    _clean_name = field_validator("name")(_clean_name)


class BankResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    name: str
    icon: str
    date_created: datetime
    date_updated: datetime
    is_active: bool
