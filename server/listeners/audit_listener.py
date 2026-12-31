import logging
from dataclasses import dataclass
from typing import Any, Callable
from uuid import UUID

from sqlalchemy.orm import Session

from entities.audit_log import AuditLog
from repositories import AuditLogRepository, UserRepository

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class AuditEvent:
    payload: dict[str, Any]  # must already be free of secrets
    success: bool
    sent_by_user_id: UUID | None


class AuditListener:
    """Receives audit events from the middleware and stores them."""

    def __init__(self, session_factory: Callable[[], Session]):
        self.session_factory = session_factory

    def __call__(self, event: AuditEvent) -> None:
        # Never raises: the request has already been answered, and a failed audit write must not
        # turn into an error for it.
        try:
            with self.session_factory() as session:
                user_id = event.sent_by_user_id
                # A token can outlive its account; the foreign key would reject the whole row.
                if user_id is not None and UserRepository(session).get(user_id) is None:
                    user_id = None
                AuditLogRepository(session).add(
                    AuditLog(
                        payload=event.payload, success=event.success, sent_by_user_id=user_id
                    )
                )
        except Exception:
            logger.exception(
                "Could not write the audit log for %s %s",
                event.payload.get("method"),
                event.payload.get("path"),
            )
