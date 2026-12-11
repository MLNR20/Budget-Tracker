from fastapi import APIRouter, Depends, status

from dependencies import Paging, RoleSvc, require_admin
from schemas.access import RoleResponse
from schemas.pagination import Page

router = APIRouter(prefix="/roles", tags=["roles"], dependencies=[Depends(require_admin)])


@router.get("/paged", response_model=Page[RoleResponse])
def page_roles(service: RoleSvc, paging: Paging):
    """`sort_by`: name or date. Deleted roles are listed too, with `is_active` false."""
    return service.page(paging)


@router.delete("/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_role(role_id: int, service: RoleSvc):
    """Soft delete: the row is kept and marked inactive."""
    service.soft_delete(role_id)
