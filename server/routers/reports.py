from datetime import date

from fastapi import APIRouter, Query, Response

from dependencies import CurrentUser, ExpenseReportSvc, allow
from services.reports import ExpenseReportType

router = APIRouter(prefix="/reports", tags=["reports"])


@router.get(
    "/expenses/pdf",
    response_class=Response,
    responses={200: {"content": {"application/pdf": {}}}},
    dependencies=[allow("transactions:view")],
)
def download_expense_pdf(
    current_user: CurrentUser,
    service: ExpenseReportSvc,
    report: ExpenseReportType = ExpenseReportType.detailed,
    category: str | None = Query(None, min_length=1, max_length=50),
    date_from: date | None = None,
    date_to: date | None = None,
    tz_offset_minutes: int = Query(0, ge=-840, le=840, description="Minutes east of UTC"),
):
    """The current user's expenses as a PDF: every expense, or totals per category."""
    filename, pdf = service.pdf(
        current_user,
        report,
        category=category,
        date_from=date_from,
        date_to=date_to,
        tz_offset_minutes=tz_offset_minutes,
    )
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
