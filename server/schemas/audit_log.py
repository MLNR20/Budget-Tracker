from uuid import UUID
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict


class AuditLogResponse(BaseModel):
    """One audited request. Secrets in `payload` were redacted before it was stored."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    payload: dict[str, Any]
    success: bool
    sent_by_user_id: UUID | None  # None for requests made without signing in
    sent_by_email: str | None = None  # looked up for the list; not stored with the log
    date_created: datetime
    date_updated: datetime
    is_active: bool
