from uuid import UUID
from entities.budget import Budget
from entities.bank import Bank
from entities.balance import Balance
from decimal import Decimal
from typing import Sequence

from sqlalchemy import func, select

from entities.card import Card
from repositories.base import BaseRepository


class CardRepository(BaseRepository[Card]):
    model = Card
    sortable = {
        "name": Card.name,
        "amount": Card.amount,
        "date": Card.date_created,
        "budget": select(Budget.name).where(Budget.id == Card.budget_id).scalar_subquery(),
        "bank": select(Bank.name).where(Bank.id == Card.bank_id).scalar_subquery(),
        # * 1.0 keeps SQLite from dividing whole numbers.
        "share": Card.amount
        * 1.0
        / func.nullif(
            select(Budget.current_amount).where(Budget.id == Card.budget_id).scalar_subquery(), 0
        ),
        # What is shown as the balance: the starting balance plus the card's transactions.
        "balance": func.coalesce(
            select(Balance.amount).where(Balance.card_id == Card.id).scalar_subquery(), 0
        )
        + Card.net,
    }
    searchable = (Card.name,)

    def get_for_user(self, card_id: UUID, user_id: UUID) -> Card | None:
        return self.first(id=card_id, user_id=user_id)

    def list_for_user(
        self, user_id: UUID, budget_id: UUID | None = None, skip: int = 0, limit: int = 100
    ) -> Sequence[Card]:
        filters = {"user_id": user_id}
        if budget_id is not None:
            filters["budget_id"] = budget_id
        return self.list(skip=skip, limit=limit, **filters)

    def allocated_by_budget(self, user_id: UUID) -> dict[UUID, Decimal]:
        """Budget id -> sum of its card amounts, for every budget of the user that has cards."""
        stmt = (
            select(Card.budget_id, func.sum(Card.amount))
            .where(Card.user_id == user_id)
            .group_by(Card.budget_id)
        )
        return dict(self.session.execute(stmt).tuples().all())

    def allocated_total(self, budget_id: UUID, exclude_card_id: UUID | None = None) -> Decimal:
        """Sum of card amounts already split out of a budget."""
        cards = self.list(limit=10_000, budget_id=budget_id)
        return sum(
            (c.amount for c in cards if c.id != exclude_card_id), start=Decimal("0.00")
        )
