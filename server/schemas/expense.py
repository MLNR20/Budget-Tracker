from uuid import UUID
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel


class ExpenseResponse(BaseModel):
    """One user's expense, as an administrator sees it."""

    id: UUID
    user_id: UUID
    user_name: str
    user_email: str
    description: str
    category: str
    amount: Decimal
    transaction_date: datetime


class Spender(BaseModel):
    id: UUID
    name: str
    email: str


class ExpenseSummary(BaseModel):
    """Totals over every user's expenses, and the choices for the list's filters."""

    total: Decimal
    this_month: Decimal  # since the 1st, in APP_TIMEZONE
    count: int
    categories: list[str]
    users: list[Spender]  # everyone who has at least one expense
