"""Reports of a list (accounts, roles, everyone's expenses). Subclasses only say which columns it has."""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import date, tzinfo
from typing import Any, Sequence

from services.clock import local_date
from services.reports.document import Cell, Column, ReportDocument, day


@dataclass(frozen=True)
class ListReportData:
    generated_by: str
    generated_on: date
    tz: tzinfo  # the reader's, for the dates in the rows
    items: Sequence[Any]
    total: int  # rows that matched, which can be more than `items`
    search: str | None = None


class ListReport(ABC):
    """Template for one list: heading and table."""

    title: str
    columns: list[Column]

    def __init__(self, data: ListReportData):
        self.data = data

    @abstractmethod
    def row(self, item: Any) -> list[Cell]:
        """One item's cells, in the order of `columns`."""

    def created(self, item: Any) -> date:
        return local_date(item.date_created, self.data.tz)

    def document(self) -> ReportDocument:
        data = self.data
        shown = len(data.items)
        summary = f"{data.total} record{'' if data.total == 1 else 's'}"
        if shown < data.total:
            summary = f"First {shown} of {summary}"
        if data.search:
            summary += f' matching "{data.search}"'
        return ReportDocument(
            title=self.title,
            author=data.generated_by,
            details=[f"Printed by {data.generated_by} on {day(data.generated_on)}"],
            summary=summary,
            columns=self.columns,
            rows=[self.row(item) for item in data.items],
            empty_text="Nothing to list.",
        )
