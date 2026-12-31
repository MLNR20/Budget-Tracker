import enum
import uuid

from sqlalchemy import Enum, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from entities.base_entity import BaseEntity


class PaymentMethod(str, enum.Enum):
    """How a debtor pays you back."""

    cash = "cash"
    bank_transfer = "bank_transfer"
    e_wallet = "e_wallet"
    other = "other"


class Debtor(BaseEntity):
    """Someone who owes the user money."""

    __tablename__ = "debtors"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    first_name: Mapped[str] = mapped_column(String(50), nullable=False)
    last_name: Mapped[str] = mapped_column(String(50), nullable=False)
    contact_no: Mapped[str | None] = mapped_column(String(20), nullable=True)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # A relative to reach them through.
    relative: Mapped[str | None] = mapped_column(String(100), nullable=True)
    payment_method: Mapped[PaymentMethod | None] = mapped_column(
        Enum(PaymentMethod, native_enum=False, length=20), nullable=True
    )
