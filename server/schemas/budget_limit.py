from uuid import UUID
from decimal import Decimal

from pydantic import BaseModel, Field


class BudgetLimitSet(BaseModel):
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)


class BudgetLimitResponse(BaseModel):
    """One category's limit in a budget, with what this month has used of it."""

    category_id: UUID
    category: str
    amount: Decimal
    spent: Decimal
    remaining: Decimal  # negative when a limit was lowered below what was already spent
