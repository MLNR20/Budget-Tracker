import uuid
from decimal import Decimal

from sqlalchemy import CheckConstraint, ForeignKey, Numeric
from sqlalchemy.orm import Mapped, mapped_column

from entities.base_entity import BaseEntity


class Balance(BaseEntity):
    """The balance of one card. Never negative."""

    __tablename__ = "balances"
    __table_args__ = (CheckConstraint("amount >= 0", name="ck_balances_amount_not_negative"),)

    card_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("cards.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
