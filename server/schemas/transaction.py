from uuid import UUID
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from entities.transaction import TransactionType


class TransactionCreate(BaseModel):
    description: str = Field(min_length=1, max_length=200)
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    type: TransactionType
    category: str = Field(min_length=1, max_length=50)  # one of the user's categories
    transaction_date: date | None = None  # today when left out
    budget_id: UUID | None = None  # expenses only; a card sets this itself
    card_id: UUID | None = None  # paid with this card (and from its bank)
    bank_id: UUID | None = None  # or straight from this bank


class TransactionUpdate(BaseModel):
    """Only the fields sent are changed."""

    description: str | None = Field(default=None, min_length=1, max_length=200)
    amount: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    type: TransactionType | None = None
    category: str | None = Field(default=None, min_length=1, max_length=50)
    transaction_date: date | None = None
    budget_id: UUID | None = None  # sent as null to take it out of its budget
    # Sending either of these replaces what it was paid with; null for both unlinks it.
    card_id: UUID | None = None
    bank_id: UUID | None = None


class TransactionSummary(BaseModel):
    """Totals over ALL of the user's transactions (not just one page)."""

    income: Decimal
    expenses: Decimal
    balance: Decimal
    count: int
    categories: list[str]  # categories in use, for filter dropdowns


class TransactionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    description: str
    amount: Decimal
    type: TransactionType
    category: str
    category_id: UUID | None
    budget_id: UUID | None
    budget_name: str | None
    card_id: UUID | None
    card_name: str | None
    bank_id: UUID | None
    bank_name: str | None
    transaction_date: datetime
    date_created: datetime
    date_updated: datetime
    is_active: bool
