from uuid import UUID
import re
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

# Digits, with an optional leading + and the usual spaces, brackets and dashes.
CONTACT_PATTERN = re.compile(r"^\+?[0-9 ()-]{7,20}$")


def _clean_name(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not value:
        raise ValueError("Name can't be blank")
    return value


def _clean_contact(value: str | None) -> str | None:
    value = (value or "").strip()
    if not value:
        return None
    if not CONTACT_PATTERN.match(value) or sum(c.isdigit() for c in value) < 7:
        raise ValueError("Enter a contact number with at least 7 digits")
    return value


class DebtorCreate(BaseModel):
    first_name: str = Field(min_length=1, max_length=50)
    last_name: str = Field(min_length=1, max_length=50)
    contact_no: str | None = Field(default=None, max_length=20)

    _names = field_validator("first_name", "last_name")(_clean_name)
    _contact = field_validator("contact_no")(_clean_contact)


class DebtorUpdate(BaseModel):
    first_name: str | None = Field(default=None, min_length=1, max_length=50)
    last_name: str | None = Field(default=None, min_length=1, max_length=50)
    contact_no: str | None = Field(default=None, max_length=20)  # sent as null to clear it

    _names = field_validator("first_name", "last_name")(_clean_name)
    _contact = field_validator("contact_no")(_clean_contact)


class DebtorResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    first_name: str
    last_name: str
    contact_no: str | None
    date_created: datetime
    date_updated: datetime
    is_active: bool
