from typing import Sequence

from entities.audit_log import AuditLog
from repositories import AuditLogRepository, UserRepository
from schemas import AuditLogResponse, Page, PageParams
from services.pagination import PaginationService


class AuditLogService:
    """The history of audited requests. Read-only: rows are written by the audit listener."""

    def __init__(self, logs: AuditLogRepository, users: UserRepository):
        self.logs = logs
        self.users = users

    def page(self, params: PageParams) -> Page[AuditLogResponse]:
        return PaginationService(self.logs).page(params, self._responses)

    def _responses(self, rows: Sequence[AuditLog]) -> list[AuditLogResponse]:
        ids = {row.sent_by_user_id for row in rows if row.sent_by_user_id is not None}
        emails = {i: user.email for i in ids if (user := self.users.get(i)) is not None}
        return [
            AuditLogResponse.model_validate(row).model_copy(
                update={"sent_by_email": emails.get(row.sent_by_user_id)}
            )
            for row in rows
        ]
