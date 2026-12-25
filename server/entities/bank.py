from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from entities.base_entity import BaseEntity


class Bank(BaseEntity):
    """A bank the user keeps money in."""

    __tablename__ = "banks"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    # Bootstrap Icons name without the "bi-" prefix, e.g. "bank" or "building".
    icon: Mapped[str] = mapped_column(String(50), default="bank", nullable=False)
    cards: Mapped[list["Card"]] = relationship(back_populates="bank", passive_deletes=True)
