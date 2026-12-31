from uuid import UUID
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from schemas.budget import BudgetResponse

ICON_PATTERN = r"^[a-z0-9-]{1,50}$"


class CardCreate(BaseModel):
    budget_id: UUID
    bank_id: UUID | None = None
    name: str = Field(min_length=1, max_length=100)
    amount: Decimal = Field(default=Decimal("0.00"), ge=0, max_digits=12, decimal_places=2)
    balance: Decimal = Field(default=Decimal("0.00"), ge=0, max_digits=12, decimal_places=2)
    icon: str = Field(default="wallet2", pattern=ICON_PATTERN)


class CardUpdate(BaseModel):
    bank_id: UUID | None = None  # sent as null to unlink the bank
    name: str | None = Field(default=None, min_length=1, max_length=100)
    amount: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    icon: str | None = Field(default=None, pattern=ICON_PATTERN)
    balance: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)


class CardResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    budget_id: UUID
    bank_id: UUID | None
    name: str
    amount: Decimal
    balance: Decimal  # what it started with
    available: Decimal  # with its transactions
    icon: str
    date_created: datetime
    date_updated: datetime
    is_active: bool


class CardWithBudget(CardResponse):
    budget_name: str
    budget_amount: Decimal
    bank_name: str | None


class BudgetWithCards(BudgetResponse):
    cards: list[CardResponse]
