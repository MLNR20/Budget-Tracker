from uuid import UUID
from datetime import datetime, time, timezone
from decimal import Decimal
from typing import Sequence
from zoneinfo import ZoneInfo

from config import APP_TIMEZONE
from entities.transaction import Transaction, TransactionType
from entities.user import User
from repositories import TransactionRepository, UserRepository
from schemas.expense import ExpenseResponse, ExpenseSummary, Spender
from schemas.pagination import Page, PageParams
from services.clock import local_today
from services.pagination import PaginationService

ZERO = Decimal("0.00")


def _name(user: User) -> str:
    return f"{user.first_name} {user.last_name}"


def _month_start() -> datetime:
    """Midnight on the 1st of this month in APP_TIMEZONE, as the UTC time the rows are stored in."""
    first = local_today().replace(day=1)
    return datetime.combine(first, time(), ZoneInfo(APP_TIMEZONE)).astimezone(timezone.utc)


class AdminExpenseService:
    """Everyone's expenses, for administrators. Read-only: only their owners change them."""

    def __init__(self, transactions: TransactionRepository, users: UserRepository):
        self.transactions = transactions
        self.users = users

    def page(
        self, params: PageParams, user_id: UUID | None = None, category: str | None = None
    ) -> Page[ExpenseResponse]:
        return PaginationService(self.transactions).page(
            params, self._responses,
            type=TransactionType.expense, user_id=user_id, category=category,
        )

    def summary(self) -> ExpenseSummary:
        total, count = self.transactions.expense_totals()
        this_month, _ = self.transactions.expense_totals(since=_month_start())
        spenders = self.users.get_many(self.transactions.spender_ids())
        return ExpenseSummary(
            total=total.quantize(ZERO),
            this_month=this_month.quantize(ZERO),
            count=count,
            categories=self.transactions.expense_categories(),
            users=[Spender(id=u.id, name=_name(u), email=u.email) for u in spenders],
        )

    def _responses(self, rows: Sequence[Transaction]) -> list[ExpenseResponse]:
        owners = {u.id: u for u in self.users.get_many({row.user_id for row in rows})}
        return [
            ExpenseResponse(
                id=row.id,
                user_id=row.user_id,
                user_name=_name(owners[row.user_id]),
                user_email=owners[row.user_id].email,
                description=row.description,
                category=row.category,
                amount=row.amount,
                transaction_date=row.transaction_date,
            )
            for row in rows
        ]
