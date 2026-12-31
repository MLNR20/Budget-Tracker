import uuid
from decimal import Decimal

from sqlalchemy import ForeignKey, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from entities.base_entity import BaseEntity


class Bank(BaseEntity):
    """A bank the user keeps money in."""

    __tablename__ = "banks"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    # Bootstrap Icons name without the "bi-" prefix, e.g. "bank" or "building".
    icon: Mapped[str] = mapped_column(String(50), default="bank", nullable=False)
    cards: Mapped[list["Card"]] = relationship(back_populates="bank", passive_deletes=True)
    # The balance it started with. Transactions are added on top (see entities.money).
    balance: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), default=Decimal("0.00"), server_default="0", nullable=False
    )

    @property
    def available(self) -> Decimal:
        return Decimal(str(self.balance or 0)) + Decimal(str(self.net or 0))
