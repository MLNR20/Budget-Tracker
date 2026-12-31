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
    budget_id: int | None = None  # expenses only


class TransactionUpdate(BaseModel):
    """Only the fields sent are changed."""

    description: str | None = Field(default=None, min_length=1, max_length=200)
    amount: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    type: TransactionType | None = None
    category: str | None = Field(default=None, min_length=1, max_length=50)
    transaction_date: date | None = None
    budget_id: int | None = None  # sent as null to take it out of its budget


class TransactionSummary(BaseModel):
    """Totals over ALL of the user's transactions (not just one page)."""

    income: Decimal
    expenses: Decimal
    balance: Decimal
    count: int
    categories: list[str]  # categories in use, for filter dropdowns


class TransactionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    description: str
    amount: Decimal
    type: TransactionType
    category: str
    category_id: int | None
    budget_id: int | None
    budget_name: str | None
    transaction_date: datetime
    date_created: datetime
    date_updated: datetime
    is_active: bool
