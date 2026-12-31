import uuid
from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from entities.base_entity import BaseEntity


class Debtor(BaseEntity):
    """Someone who owes the user money."""

    __tablename__ = "debtors"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    first_name: Mapped[str] = mapped_column(String(50), nullable=False)
    last_name: Mapped[str] = mapped_column(String(50), nullable=False)
    contact_no: Mapped[str | None] = mapped_column(String(20), nullable=True)
