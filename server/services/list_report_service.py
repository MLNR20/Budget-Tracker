from datetime import datetime, timedelta, timezone
from typing import Callable

from entities.user import User
from schemas.pagination import Page, PageParams
from services.reports import ExportedFile, ExporterFactory, ExportFormat
from services.reports.list_factory import ListReportFactory, ListReportType
from services.reports.listing import ListReportData

# The most rows one file holds; the heading says so when a list is longer.
PRINT_LIMIT = 5000


def export_list(
    report_type: ListReportType,
    file_format: ExportFormat,
    fetch_page: Callable[[PageParams], Page],
    user: User,
    params: PageParams,
    tz_offset_minutes: int = 0,
) -> ExportedFile:
    """A file of every row the table's search matches, in its order."""
    page = fetch_page(params.model_copy(update={"page": 1, "page_size": PRINT_LIMIT}))
    tz = timezone(timedelta(minutes=tz_offset_minutes))
    data = ListReportData(
        generated_by=f"{user.first_name} {user.last_name}",
        generated_on=datetime.now(tz).date(),
        tz=tz,
        items=page.items,
        total=page.total,
        search=(params.search or "").strip() or None,
    )
    report = ListReportFactory.create(report_type, data)
    name = f"{report_type.value}-{data.generated_on}"
    return ExporterFactory.create(file_format).export(report.document(), name)
