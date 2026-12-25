from datetime import date

from fastapi import APIRouter, Query, Response

from dependencies import CurrentUser, ExpenseReportSvc, allow
from routers.downloads import FILE_RESPONSES, TzOffset, file_response
from services.reports import ExpenseReportType, ExportFormat

router = APIRouter(prefix="/reports", tags=["reports"])


@router.get(
    "/expenses/{file_format}",
    response_class=Response,
    responses=FILE_RESPONSES,
    dependencies=[allow("transactions:view")],
)
def download_expenses(
    file_format: ExportFormat,
    current_user: CurrentUser,
    service: ExpenseReportSvc,
    report: ExpenseReportType = ExpenseReportType.detailed,
    category: str | None = Query(None, min_length=1, max_length=50),
    date_from: date | None = None,
    date_to: date | None = None,
    tz_offset_minutes: TzOffset = 0,
):
    """The current user's expenses as a PDF or CSV file: every expense, or totals per category."""
    return file_response(
        service.export(
            current_user,
            report,
            file_format,
            category=category,
            date_from=date_from,
            date_to=date_to,
            tz_offset_minutes=tz_offset_minutes,
        )
    )
