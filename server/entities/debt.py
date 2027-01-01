import enum
import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import Date, Enum, ForeignKey, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from entities.base_entity import BaseEntity


class DebtStatus(str, enum.Enum):
    unpaid = "unpaid"
    partially_paid = "partially_paid"
    paid = "paid"


class Debt(BaseEntity):
    """Money a debtor borrowed from the user."""

    __tablename__ = "debts"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    debtor_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("debtors.id", ondelete="CASCADE"), index=True, nullable=False
    )
    debtor: Mapped["Debtor"] = relationship(lazy="selectin")
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    borrowed_date: Mapped[date] = mapped_column(Date, nullable=False)
    description: Mapped[str] = mapped_column(String(200), nullable=False)
    status: Mapped[DebtStatus] = mapped_column(
        Enum(DebtStatus, native_enum=False, length=20), default=DebtStatus.unpaid, nullable=False
    )

    @property
    def debtor_name(self) -> str:
        return f"{self.debtor.first_name} {self.debtor.last_name}"
