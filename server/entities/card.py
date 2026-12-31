import uuid
from decimal import Decimal

from sqlalchemy import ForeignKey, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from entities.balance import Balance
from entities.base_entity import BaseEntity


class Card(BaseEntity):
    """A slice of a budget. A budget is split across cards, each holding part of its amount."""

    __tablename__ = "cards"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    budget_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("budgets.id", ondelete="CASCADE"), index=True, nullable=False
    )
    # Many cards to one bank; optional, and cleared if the bank is deleted.
    bank_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("banks.id", ondelete="SET NULL"), index=True, nullable=True
    )
    bank: Mapped["Bank | None"] = relationship(back_populates="cards")
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    # Bootstrap Icons name without the "bi-" prefix, e.g. "cart" or "house".
    icon: Mapped[str] = mapped_column(String(50), default="wallet2", nullable=False)
    # Portion of the budget's current_amount assigned to this card.
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)

    # The balance the card started with. One per card, saved and deleted with it.
    balance_record: Mapped[Balance | None] = relationship(
        cascade="all, delete-orphan", passive_deletes=True, lazy="selectin"
    )

    @property
    def available(self) -> Decimal:
        """The starting balance plus what transactions have added or taken (see entities.money)."""
        return self.balance + Decimal(str(self.net or 0))

    @property
    def balance(self) -> Decimal:
        return self.balance_record.amount if self.balance_record else Decimal("0.00")

    @balance.setter
    def balance(self, value: Decimal) -> None:
        if self.balance_record is None:
            self.balance_record = Balance(amount=value)
        else:
            self.balance_record.amount = value
