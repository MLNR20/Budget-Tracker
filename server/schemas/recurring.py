from uuid import UUID
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator

from entities.recurring_transaction import Frequency
from entities.transaction import TransactionType


class RecurringCreate(BaseModel):
    description: str = Field(min_length=1, max_length=200)
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    type: TransactionType
    category: str = Field(min_length=1, max_length=50)
    frequency: Frequency
    start_date: date
    end_date: date | None = None

    @field_validator("end_date")
    @classmethod
    def _end_not_before_start(cls, value: date | None, info: ValidationInfo):
        start = info.data.get("start_date")  # missing when it is itself invalid
        if value is not None and start is not None and value < start:
            raise ValueError("The end date can't be before the start date.")
        return value


class RecurringUpdate(BaseModel):
    """Frequency and start date are fixed once created (delete and recreate to change them)."""

    description: str | None = Field(default=None, min_length=1, max_length=200)
    amount: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    type: TransactionType | None = None
    category: str | None = Field(default=None, min_length=1, max_length=50)
    end_date: date | None = None  # send null to remove the end date
    is_active: bool | None = None  # false = pause, true = resume


class RecurringResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    description: str
    amount: Decimal
    type: TransactionType
    category: str
    frequency: Frequency
    start_date: date
    end_date: date | None
    next_run_date: date
    occurrences_generated: int
    is_active: bool
    date_created: datetime
    date_updated: datetime


class ProcessResult(BaseModel):
    created: int
