from sqlalchemy import String, cast, select

from entities.audit_log import AuditLog
from entities.user import User
from repositories.base import BaseRepository


class AuditLogRepository(BaseRepository[AuditLog]):
    model = AuditLog
    sortable = {
        "date": AuditLog.date_created,
        "user": select(User.email).where(User.id == AuditLog.sent_by_user_id).scalar_subquery(),
        # Action is worked out from the method and path, so this groups the same actions.
        "action": AuditLog.payload["method"].as_string() + " " + AuditLog.payload["path"].as_string(),
        "request": AuditLog.payload["path"].as_string(),
        "result": AuditLog.success,
    }
    # The JSON as text, so a method, path or status code can be searched for.
    searchable = (cast(AuditLog.payload, String),)
    default_order = (AuditLog.date_created.desc(), AuditLog.id.desc())  # newest first
