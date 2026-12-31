from uuid import UUID
from entities.user import User
from datetime import datetime
from decimal import Decimal
from typing import Sequence

from sqlalchemy import delete, func, select

from entities.transaction import Transaction, TransactionType
from repositories.base import BaseRepository


class TransactionRepository(BaseRepository[Transaction]):
    model = Transaction
    sortable = {
        "date": Transaction.transaction_date,
        "description": Transaction.description,
        "category": Transaction.category,
        "type": Transaction.type,
        "amount": Transaction.amount,
        "user": select(User.first_name + " " + User.last_name)
        .where(User.id == Transaction.user_id)
        .scalar_subquery(),
    }
    searchable = (Transaction.description, Transaction.category)
    default_order = (Transaction.transaction_date.desc(), Transaction.id.desc())  # newest first

    def get_for_user(self, transaction_id: UUID, user_id: UUID) -> Transaction | None:
        return self.first(id=transaction_id, user_id=user_id)

    def list_for_user(
        self, user_id: UUID, skip: int = 0, limit: int = 100
    ) -> Sequence[Transaction]:
        """Newest first."""
        return self.list(
            skip=skip,
            limit=limit,
            order_by=(Transaction.transaction_date.desc(), Transaction.id.desc()),
            user_id=user_id,
        )

    def list_for_analytics(
        self,
        user_id: UUID,
        type: TransactionType | None = None,
        category: str | None = None,
    ) -> Sequence[Transaction]:
        """All of a user's transactions, optionally narrowed by type/category (oldest first).

        Date filtering and grouping are done by the analytics service in Python so the result is
        identical on SQLite and PostgreSQL (they handle timezone-aware datetimes differently).
        """
        stmt = select(Transaction).where(Transaction.user_id == user_id)
        if type is not None:
            stmt = stmt.where(Transaction.type == type)
        if category is not None:
            stmt = stmt.where(Transaction.category == category)
        stmt = stmt.order_by(Transaction.transaction_date.asc(), Transaction.id.asc())
        return self.session.scalars(stmt).all()

    def categories_for_user(self, user_id: UUID) -> list[str]:
        stmt = (
            select(Transaction.category)
            .where(Transaction.user_id == user_id)
            .distinct()
            .order_by(Transaction.category)
        )
        return list(self.session.scalars(stmt).all())

    def totals_for_user(self, user_id: UUID) -> Sequence[tuple[TransactionType, Decimal, int]]:
        """(type, sum of amounts, number of rows) per transaction type."""
        stmt = (
            select(Transaction.type, func.sum(Transaction.amount), func.count())
            .where(Transaction.user_id == user_id)
            .group_by(Transaction.type)
        )
        return self.session.execute(stmt).tuples().all()

    def delete_all_for_user(self, user_id: UUID) -> None:
        self.session.execute(delete(Transaction).where(Transaction.user_id == user_id))
        self.session.commit()

    # ---- across all users, for administrators ----

    def expense_totals(self, since: datetime | None = None) -> tuple[Decimal, int]:
        """(sum of amounts, number of rows) of everyone's expenses."""
        stmt = select(func.coalesce(func.sum(Transaction.amount), 0), func.count()).where(
            Transaction.type == TransactionType.expense
        )
        if since is not None:
            stmt = stmt.where(Transaction.transaction_date >= since)
        total, count = self.session.execute(stmt).one()
        return Decimal(total), count

    def expense_categories(self) -> list[str]:
        stmt = (
            select(Transaction.category)
            .where(Transaction.type == TransactionType.expense)
            .distinct()
            .order_by(Transaction.category)
        )
        return list(self.session.scalars(stmt).all())

    def spender_ids(self) -> set[UUID]:
        stmt = select(Transaction.user_id).where(Transaction.type == TransactionType.expense)
        return set(self.session.scalars(stmt.distinct()).all())
