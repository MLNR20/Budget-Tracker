import uuid
from sqlalchemy import Boolean, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from entities.base_entity import BaseEntity


class PageVisit(BaseEntity):
    """One page opened by one user (`date_created` is when), written by the page listener."""

    __tablename__ = "page_visits"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    page_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("pages.id", ondelete="CASCADE"), index=True, nullable=False
    )
    # False when the user asked for a page they may not open.
    allowed: Mapped[bool] = mapped_column(Boolean, nullable=False)
