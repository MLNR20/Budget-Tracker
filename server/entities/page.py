from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from entities.base_entity import BaseEntity


class Page(BaseEntity):
    """A page of the app. Rows are created from `services/page_registry.py`; `is_active` False means
    the page was soft deleted: nobody can open it until it is restored."""

    __tablename__ = "pages"

    key: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
