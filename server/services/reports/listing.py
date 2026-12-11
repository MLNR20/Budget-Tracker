"""PDFs of a list (accounts, roles). Subclasses only say which columns it has."""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import date, tzinfo
from io import BytesIO
from typing import Any, Sequence

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.platypus import Flowable, SimpleDocTemplate, Spacer, Table, TableStyle

from services.clock import local_date
from services.reports.base import (
    CELL,
    CELL_HEAD,
    CONTENT_WIDTH,
    HEADER_STYLE,
    MARGIN,
    STRIPES,
    SUBTITLE,
    TITLE,
    day,
    page_number,
    text,
)


@dataclass(frozen=True)
class ListReportData:
    generated_by: str
    generated_on: date
    tz: tzinfo  # the reader's, for the dates in the rows
    items: Sequence[Any]
    total: int  # rows that matched, which can be more than `items`
    search: str | None = None


class ListPdfReport(ABC):
    """Template for one printed list: heading, a striped table and page numbers."""

    title: str
    columns: list[str]
    widths: list[float]  # fractions of the page's content width, one per column

    def __init__(self, data: ListReportData):
        self.data = data

    @abstractmethod
    def row(self, item: Any) -> list[str]:
        """One item's cells, in the order of `columns`."""

    def created(self, item: Any) -> str:
        return day(local_date(item.date_created, self.data.tz))

    def render(self) -> bytes:
        buffer = BytesIO()
        document = SimpleDocTemplate(
            buffer,
            pagesize=A4,
            leftMargin=MARGIN,
            rightMargin=MARGIN,
            topMargin=MARGIN,
            bottomMargin=MARGIN,
            title=self.title,
            author=self.data.generated_by,
        )
        story = self._heading()
        story.append(self._table() if self.data.items else text("Nothing to list."))
        document.build(story, onFirstPage=page_number, onLaterPages=page_number)
        return buffer.getvalue()

    def _heading(self) -> list[Flowable]:
        data = self.data
        shown = len(data.items)
        summary = f"{data.total} record{'' if data.total == 1 else 's'}"
        if shown < data.total:
            summary = f"First {shown} of {summary}"
        if data.search:
            summary += f' matching "{data.search}"'
        return [
            text(self.title, TITLE),
            text(f"Printed by {data.generated_by} on {day(data.generated_on)}", SUBTITLE),
            Spacer(1, 4 * mm),
            text(summary, CELL_HEAD),
            Spacer(1, 4 * mm),
        ]

    def _table(self) -> Table:
        data = [
            [text(name, CELL_HEAD) for name in self.columns],
            *([text(value, CELL) for value in self.row(item)] for item in self.data.items),
        ]
        table = Table(data, colWidths=[w * CONTENT_WIDTH for w in self.widths], repeatRows=1)
        table.setStyle(
            TableStyle(
                [*HEADER_STYLE, ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, STRIPES])]
            )
        )
        return table
