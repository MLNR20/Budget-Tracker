from fastapi import APIRouter, Depends

from dependencies import AuditLogSvc, Paging, require_admin
from schemas import AuditLogResponse, Page

router = APIRouter(prefix="/audit-logs", tags=["audit logs"], dependencies=[Depends(require_admin)])


@router.get("/paged", response_model=Page[AuditLogResponse])
def page_audit_logs(service: AuditLogSvc, paging: Paging):
    """Newest first. `search` looks in the request's payload; `sort_by`: date."""
    return service.page(paging)
