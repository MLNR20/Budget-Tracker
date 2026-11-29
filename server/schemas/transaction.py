from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from entities.transaction import TransactionType


class TransactionCreate(BaseModel):
    description: str = Field(min_length=1, max_length=200)
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    type: TransactionType
    category: str = Field(min_length=1, max_length=50)


class TransactionUpdate(BaseModel):
    """Only the fields sent are changed. The transaction date is fixed."""

    description: str | None = Field(default=None, min_length=1, max_length=200)
    amount: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    type: TransactionType | None = None
    category: str | None = Field(default=None, min_length=1, max_length=50)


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
    date_created: datetime
    date_updated: datetime
    is_active: bool
