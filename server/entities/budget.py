import uuid
from decimal import Decimal

from sqlalchemy import ForeignKey, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column

from entities.base_entity import BaseEntity


class Budget(BaseEntity):
    __tablename__ = "budgets"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    # The amount the user currently has in this budget.
    current_amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), default=Decimal("0.00"), nullable=False
    )

    @property
    def spent(self) -> Decimal:
        """What expenses have taken out of it (see entities.money)."""
        return Decimal(str(self.expenses or 0)).quantize(Decimal("0.00"))

    @property
    def left(self) -> Decimal:
        return self.current_amount - self.spent
