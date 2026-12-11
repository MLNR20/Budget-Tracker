from fastapi import APIRouter, Depends, status

from dependencies import AccountSvc, AdminUser, Paging, require_admin
from schemas.access import AccountResponse
from schemas.pagination import Page

router = APIRouter(prefix="/accounts", tags=["accounts"], dependencies=[Depends(require_admin)])


@router.get("/paged", response_model=Page[AccountResponse])
def page_accounts(service: AccountSvc, paging: Paging):
    """`sort_by`: name, email or date. Deleted accounts are listed too, with `is_active` false."""
    return service.page(paging)


@router.delete("/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(account_id: int, admin: AdminUser, service: AccountSvc):
    """Soft delete: the account is kept but can no longer sign in."""
    service.soft_delete(account_id, admin)
