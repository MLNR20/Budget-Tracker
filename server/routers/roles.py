from uuid import UUID
from fastapi import APIRouter, Depends, Response, status

from dependencies import AdminUser, Paging, PermissionSvc, RoleSvc, require_admin
from schemas.access import (
    RoleCreate,
    RoleOption,
    RolePermission,
    RolePermissionsUpdate,
    RoleResponse,
    RoleUpdate,
)
from routers.downloads import FILE_RESPONSES, TzOffset, file_response
from schemas.pagination import Page
from services.list_report_service import export_list
from services.reports import ExportFormat
from services.reports.list_factory import ListReportType

router = APIRouter(prefix="/roles", tags=["roles"], dependencies=[Depends(require_admin)])


@router.get("/paged", response_model=Page[RoleResponse])
def page_roles(service: RoleSvc, paging: Paging):
    """`sort_by`: name or date. Deleted roles are listed too, with `is_active` false."""
    return service.page(paging)


@router.get("/options", response_model=list[RoleOption])
def role_options(service: RoleSvc):
    """The roles that can be assigned to an account."""
    return service.options()


@router.get("/{file_format}", response_class=Response, responses=FILE_RESPONSES)
def export_roles(
    file_format: ExportFormat,
    admin: AdminUser,
    service: RoleSvc,
    paging: Paging,
    tz_offset_minutes: TzOffset = 0,
):
    """The list as a PDF or CSV file: every row matching `search`, in the `sort_by` order."""
    return file_response(
        export_list(
            ListReportType.roles, file_format, service.page, admin, paging, tz_offset_minutes
        )
    )


@router.delete("/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_role(role_id: UUID, service: RoleSvc):
    """Soft delete: the row is kept and marked inactive."""
    service.soft_delete(role_id)


@router.post("", response_model=RoleResponse, status_code=status.HTTP_201_CREATED)
def create_role(data: RoleCreate, service: RoleSvc):
    """A new role can do nothing until it is given permissions."""
    return service.create(data)


@router.patch("/{role_id}", response_model=RoleResponse)
def update_role(role_id: UUID, data: RoleUpdate, service: RoleSvc):
    return service.update(role_id, data)


@router.post("/{role_id}/restore", status_code=status.HTTP_204_NO_CONTENT)
def restore_role(role_id: UUID, service: RoleSvc):
    service.restore(role_id)


@router.get("/{role_id}/permissions", response_model=list[RolePermission])
def read_role_permissions(role_id: UUID, permissions: PermissionSvc):
    return permissions.role_permissions(role_id)


@router.put("/{role_id}/permissions", status_code=status.HTTP_204_NO_CONTENT)
def set_role_permissions(role_id: UUID, data: RolePermissionsUpdate, permissions: PermissionSvc):
    permissions.set_role_permissions(role_id, data.permissions)
