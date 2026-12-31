import uuid
from sqlalchemy import ForeignKey, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

from entities.base_entity import BaseEntity

# What a user starts with; they can rename, add and delete from there.
DEFAULT_CATEGORIES = ("Food", "Transport", "Bills", "Shopping", "Entertainment", "Salary", "Other")


class Category(BaseEntity):
    """One of a user's own transaction categories."""

    __tablename__ = "categories"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(50), nullable=False)


# One name per user, ignoring case.
Index("uq_categories_user_name", Category.user_id, func.lower(Category.name), unique=True)
