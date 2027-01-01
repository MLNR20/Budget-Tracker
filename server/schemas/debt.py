from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from entities.debt import DebtStatus


def _clean_text(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not value:
        raise ValueError("Description can't be blank")
    return value


class DebtCreate(BaseModel):
    debtor_id: UUID
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    borrowed_date: date
    description: str = Field(min_length=1, max_length=200)
    status: DebtStatus = DebtStatus.unpaid

    _text = field_validator("description")(_clean_text)


class DebtUpdate(BaseModel):
    """Only the fields sent are changed."""

    debtor_id: UUID | None = None
    amount: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    borrowed_date: date | None = None
    description: str | None = Field(default=None, min_length=1, max_length=200)
    status: DebtStatus | None = None

    _text = field_validator("description")(_clean_text)


class DebtResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    debtor_id: UUID
    debtor_name: str
    amount: Decimal
    borrowed_date: date
    description: str
    status: DebtStatus
    date_created: datetime
    date_updated: datetime
    is_active: bool
