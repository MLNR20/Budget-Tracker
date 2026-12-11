from fastapi import APIRouter, Depends, Response, status

from dependencies import AdminUser, Paging, RoleSvc, require_admin
from schemas.access import RoleResponse
from routers.pdf import TzOffset, pdf_response
from schemas.pagination import Page
from services.list_report_service import list_pdf
from services.reports.list_factory import ListReportType

router = APIRouter(prefix="/roles", tags=["roles"], dependencies=[Depends(require_admin)])


@router.get("/paged", response_model=Page[RoleResponse])
def page_roles(service: RoleSvc, paging: Paging):
    """`sort_by`: name or date. Deleted roles are listed too, with `is_active` false."""
    return service.page(paging)


@router.get(
    "/pdf", response_class=Response, responses={200: {"content": {"application/pdf": {}}}}
)
def print_roles(admin: AdminUser, service: RoleSvc, paging: Paging, tz_offset_minutes: TzOffset = 0):
    """The list as a PDF: every row matching `search`, in the `sort_by` order."""
    return pdf_response(
        *list_pdf(ListReportType.roles, service.page, admin, paging, tz_offset_minutes)
    )


@router.delete("/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_role(role_id: int, service: RoleSvc):
    """Soft delete: the row is kept and marked inactive."""
    service.soft_delete(role_id)
