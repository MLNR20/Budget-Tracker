import uuid
from uuid import UUID
from typing import Any

from sqlalchemy import JSON, Boolean, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from entities.base_entity import BaseEntity
from entities.ids import new_id


class AuditLog(BaseEntity):
    """One audited request. `date_created`, `date_updated` and `is_active` come from the base."""

    __tablename__ = "audit_logs"

    # Same attribute as every other entity (`id`), stored in a column named `audit_id`.
    id: Mapped[uuid.UUID] = mapped_column("audit_id", primary_key=True, default=new_id)
    # What was asked for: method, path, query, body (secrets redacted) and the response status.
    payload: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    success: Mapped[bool] = mapped_column(Boolean, nullable=False)
    # Empty for requests made without an access token (sign-up, login, password reset).
    # SET NULL, not CASCADE: the history must outlive the account it points to.
    sent_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True
    )
