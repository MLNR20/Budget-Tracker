from uuid import UUID
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field


class BudgetCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    current_amount: Decimal = Field(default=Decimal("0.00"), ge=0, max_digits=12, decimal_places=2)


class BudgetUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    current_amount: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)


class BudgetResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    name: str
    current_amount: Decimal
    spent: Decimal  # expenses taken from it
    left: Decimal  # current_amount minus spent; below zero when overspent
    date_created: datetime
    date_updated: datetime
    is_active: bool


class BudgetOption(BaseModel):
    """Every budget in brief, for dropdowns and "left to split" hints."""

    id: UUID
    name: str
    current_amount: Decimal
    allocated: Decimal  # sum of its cards
    goal_id: UUID | None  # the goal it funds, if any
