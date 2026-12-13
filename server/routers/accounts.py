from fastapi import APIRouter, Depends, Response, status

from dependencies import AccountSvc, AdminUser, Paging, require_admin
from schemas.access import AccountCreate, AccountResponse, AccountUpdate
from routers.pdf import TzOffset, pdf_response
from schemas.pagination import Page
from services.list_report_service import list_pdf
from services.reports.list_factory import ListReportType

router = APIRouter(prefix="/accounts", tags=["accounts"], dependencies=[Depends(require_admin)])


@router.get("/paged", response_model=Page[AccountResponse])
def page_accounts(service: AccountSvc, paging: Paging):
    """`sort_by`: name, email or date. Deleted accounts are listed too, with `is_active` false."""
    return service.page(paging)


@router.get(
    "/pdf", response_class=Response, responses={200: {"content": {"application/pdf": {}}}}
)
def print_accounts(admin: AdminUser, service: AccountSvc, paging: Paging, tz_offset_minutes: TzOffset = 0):
    """The list as a PDF: every row matching `search`, in the `sort_by` order."""
    return pdf_response(
        *list_pdf(ListReportType.accounts, service.page, admin, paging, tz_offset_minutes)
    )


@router.delete("/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(account_id: int, admin: AdminUser, service: AccountSvc):
    """Soft delete: the account is kept but can no longer sign in."""
    service.soft_delete(account_id, admin)


@router.post("", response_model=AccountResponse, status_code=status.HTTP_201_CREATED)
def create_account(data: AccountCreate, service: AccountSvc):
    return service.create(data)


@router.patch("/{account_id}", response_model=AccountResponse)
def update_account(account_id: int, data: AccountUpdate, admin: AdminUser, service: AccountSvc):
    """Change an account's details, or assign it a role."""
    return service.update(account_id, data, admin)


@router.post("/{account_id}/restore", status_code=status.HTTP_204_NO_CONTENT)
def restore_account(account_id: int, service: AccountSvc):
    service.restore(account_id)
