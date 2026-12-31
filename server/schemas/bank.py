from uuid import UUID
from datetime import datetime
from decimal import Decimal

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
    balance: Decimal = Field(default=Decimal("0.00"), ge=0, max_digits=12, decimal_places=2)
    icon: str = Field(default="bank", pattern=ICON_PATTERN)

    _clean_name = field_validator("name")(_clean_name)


class BankUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    balance: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    icon: str | None = Field(default=None, pattern=ICON_PATTERN)

    _clean_name = field_validator("name")(_clean_name)


class BankResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    name: str
    icon: str
    balance: Decimal  # what it started with
    available: Decimal  # with its transactions
    date_created: datetime
    date_updated: datetime
    is_active: bool
