from uuid import UUID
import re
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from entities.debtor import PaymentMethod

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


def _blank_as_none(value):
    """An empty box means "no value", for the optional fields."""
    if isinstance(value, str):
        return value.strip() or None
    return value


class DebtorCreate(BaseModel):
    first_name: str = Field(min_length=1, max_length=50)
    last_name: str = Field(min_length=1, max_length=50)
    contact_no: str | None = Field(default=None, max_length=20)
    email: EmailStr | None = None
    relative: str | None = Field(default=None, max_length=100)
    payment_method: PaymentMethod | None = None

    _names = field_validator("first_name", "last_name")(_clean_name)
    _contact = field_validator("contact_no")(_clean_contact)
    _blanks = field_validator("email", "relative", "payment_method", mode="before")(_blank_as_none)


class DebtorUpdate(BaseModel):
    first_name: str | None = Field(default=None, min_length=1, max_length=50)
    last_name: str | None = Field(default=None, min_length=1, max_length=50)
    # The optional ones are cleared by sending them as null.
    contact_no: str | None = Field(default=None, max_length=20)
    email: EmailStr | None = None
    relative: str | None = Field(default=None, max_length=100)
    payment_method: PaymentMethod | None = None

    _names = field_validator("first_name", "last_name")(_clean_name)
    _contact = field_validator("contact_no")(_clean_contact)
    _blanks = field_validator("email", "relative", "payment_method", mode="before")(_blank_as_none)


class DebtorOption(BaseModel):
    """A debtor in brief, for dropdowns."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    first_name: str
    last_name: str


class DebtorResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    first_name: str
    last_name: str
    contact_no: str | None
    email: str | None
    relative: str | None
    payment_method: PaymentMethod | None
    date_created: datetime
    date_updated: datetime
    is_active: bool
