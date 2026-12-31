from uuid import UUID
from fastapi import APIRouter, Depends, status

from database import SessionLocal
from dependencies import CurrentUser, Paging, PermissionSvc, require_admin
from listeners import PageEvent, PageListener
from schemas.access import Access, PageResponse
from schemas.pagination import Page
from services.exceptions import NotFoundError
from services.page_registry import PAGES_BY_KEY

router = APIRouter(prefix="/pages", tags=["pages"])

page_listener = PageListener(SessionLocal)
_admin = [Depends(require_admin)]


@router.post("/{key}/visit", response_model=Access)
def visit_page(key: str, current_user: CurrentUser, permissions: PermissionSvc):
    """The client calls this for every page it opens. It answers with what the user may do now, so
    a change an administrator makes applies at the next page change."""
    if key not in PAGES_BY_KEY:
        raise NotFoundError("Page not found")
    access = permissions.access_for(current_user.id)
    page_listener(PageEvent(current_user.id, key, allowed=key in access.permissions))
    return access


@router.get("/paged", response_model=Page[PageResponse], dependencies=_admin)
def page_pages(permissions: PermissionSvc, paging: Paging):
    """`sort_by`: name or date. Deleted pages are listed too, with `is_active` false."""
    return permissions.page(paging)


@router.delete("/{page_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=_admin)
def delete_page(page_id: UUID, permissions: PermissionSvc):
    """Soft delete: nobody can open the page until it is restored. No data is removed."""
    permissions.soft_delete_page(page_id)


@router.post("/{page_id}/restore", status_code=status.HTTP_204_NO_CONTENT, dependencies=_admin)
def restore_page(page_id: UUID, permissions: PermissionSvc):
    permissions.restore_page(page_id)
