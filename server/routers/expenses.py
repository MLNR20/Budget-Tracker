from uuid import UUID
from fastapi import APIRouter, Depends, Query, Response

from dependencies import AdminExpenseSvc, AdminUser, Paging, require_admin
from routers.downloads import FILE_RESPONSES, TzOffset, file_response
from schemas import Page
from schemas.expense import ExpenseResponse, ExpenseSummary
from services.list_report_service import export_list
from services.reports import ExportFormat
from services.reports.list_factory import ListReportType

router = APIRouter(prefix="/expenses", tags=["expenses"], dependencies=[Depends(require_admin)])


@router.get("/paged", response_model=Page[ExpenseResponse])
def page_expenses(
    service: AdminExpenseSvc,
    paging: Paging,
    user_id: UUID | None = None,
    category: str | None = Query(None, max_length=50),
):
    """Every user's expenses, newest first. `search` looks in description and category;
    `sort_by`: date, description, category or amount."""
    return service.page(paging, user_id=user_id, category=category)


@router.get("/summary", response_model=ExpenseSummary)
def summarize_expenses(service: AdminExpenseSvc):
    return service.summary()


# Declared last, so "paged" and "summary" are never read as a file format.
@router.get("/{file_format}", response_class=Response, responses=FILE_RESPONSES)
def export_expenses(
    file_format: ExportFormat,
    admin: AdminUser,
    service: AdminExpenseSvc,
    paging: Paging,
    tz_offset_minutes: TzOffset = 0,
):
    """The list as a PDF or CSV file: every row matching `search`, in the `sort_by` order."""
    return file_response(
        export_list(
            ListReportType.expenses, file_format, service.page, admin, paging, tz_offset_minutes
        )
    )
