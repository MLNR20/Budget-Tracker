from uuid import UUID
from datetime import datetime
from decimal import Decimal

from sqlalchemy import func, select

from entities.budget_limit import BudgetLimit
from entities.category import Category
from entities.transaction import Transaction, TransactionType
from repositories.base import BaseRepository


class BudgetLimitRepository(BaseRepository[BudgetLimit]):
    model = BudgetLimit

    def find(self, budget_id: UUID, category_id: UUID, lock: bool = False) -> BudgetLimit | None:
        """`lock` holds the row until the session commits, so two expenses added at once can't
        both fit into the same remaining amount. (SQLite has no row locks and ignores it.)"""
        stmt = select(BudgetLimit).where(
            BudgetLimit.budget_id == budget_id, BudgetLimit.category_id == category_id
        )
        if lock:
            stmt = stmt.with_for_update()
        return self.session.scalars(stmt).first()

    def with_names(self, budget_id: UUID) -> list[tuple[BudgetLimit, str]]:
        """A budget's limits with their category names, by name."""
        stmt = (
            select(BudgetLimit, Category.name)
            .join(Category, Category.id == BudgetLimit.category_id)
            .where(BudgetLimit.budget_id == budget_id)
            .order_by(Category.name)
        )
        return list(self.session.execute(stmt).tuples().all())

    def spent(
        self,
        budget_id: UUID,
        category_id: UUID,
        start: datetime,
        end: datetime,
        excluding: int | None = None,
    ) -> Decimal:
        """Expenses taken from the budget for the category, dated in [start, end)."""
        stmt = select(func.coalesce(func.sum(Transaction.amount), 0)).where(
            Transaction.budget_id == budget_id,
            Transaction.category_id == category_id,
            Transaction.type == TransactionType.expense,
            Transaction.transaction_date >= start,
            Transaction.transaction_date < end,
        )
        if excluding is not None:
            stmt = stmt.where(Transaction.id != excluding)
        return Decimal(self.session.scalar(stmt))
