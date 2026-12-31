import enum
from datetime import datetime
from decimal import Decimal

from sqlalchemy import DateTime, Enum, ForeignKey, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from entities.base_entity import BaseEntity, utc_now


class TransactionType(str, enum.Enum):
    income = "income"
    expense = "expense"


class Transaction(BaseEntity):
    """A single income or expense. `transaction_date` is when it happened; `date_created` is when
    it was typed in."""

    __tablename__ = "transactions"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    description: Mapped[str] = mapped_column(String(200), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    type: Mapped[TransactionType] = mapped_column(
        Enum(TransactionType, native_enum=False, length=10), nullable=False
    )
    # The category's name, and a link to it. The link is empty once that category is deleted.
    category: Mapped[str] = mapped_column(String(50), nullable=False)
    category_id: Mapped[int | None] = mapped_column(
        ForeignKey("categories.id", ondelete="SET NULL", name="fk_transactions_category_id"),
        index=True,
    )
    # The budget an expense was taken from, if any.
    budget_id: Mapped[int | None] = mapped_column(
        ForeignKey("budgets.id", ondelete="SET NULL", name="fk_transactions_budget_id"),
        index=True,
    )
    budget: Mapped["Budget | None"] = relationship(lazy="selectin")
    transaction_date: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    @property
    def budget_name(self) -> str | None:
        return self.budget.name if self.budget else None
