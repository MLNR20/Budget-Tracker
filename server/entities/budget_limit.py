import uuid
from decimal import Decimal

from sqlalchemy import ForeignKey, Numeric, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from entities.base_entity import BaseEntity


class BudgetLimit(BaseEntity):
    """The most that may be spent on one category out of one budget in a calendar month."""

    __tablename__ = "budget_limits"
    __table_args__ = (
        UniqueConstraint("budget_id", "category_id", name="uq_budget_limits_budget_category"),
    )

    budget_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("budgets.id", ondelete="CASCADE"), index=True, nullable=False
    )
    category_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("categories.id", ondelete="CASCADE"), index=True, nullable=False
    )
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
