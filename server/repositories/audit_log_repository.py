from sqlalchemy import String, cast

from entities.audit_log import AuditLog
from repositories.base import BaseRepository


class AuditLogRepository(BaseRepository[AuditLog]):
    model = AuditLog
    sortable = {"date": AuditLog.date_created}
    # The JSON as text, so a method, path or status code can be searched for.
    searchable = (cast(AuditLog.payload, String),)
    default_order = (AuditLog.date_created.desc(), AuditLog.id.desc())  # newest first
