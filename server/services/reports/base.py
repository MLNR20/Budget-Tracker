"""What every expense report shares. Subclasses only say which table it has."""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from services.reports.document import Cell, Column, ReportDocument, day, money


@dataclass(frozen=True)
class ExpenseLine:
    spent_on: date
    description: str
    category: str
    amount: Decimal


@dataclass(frozen=True)
class ExpenseReportData:
    owner_name: str
    generated_on: date
    expenses: list[ExpenseLine]  # oldest first
    date_from: date | None = None
    date_to: date | None = None
    category: str | None = None

    @property
    def total(self) -> Decimal:
        return sum((line.amount for line in self.expenses), Decimal("0.00"))


class ExpenseReport(ABC):
    """Template for one kind of expense report: heading, totals line and table."""

    title: str
    columns: list[Column]

    def __init__(self, data: ExpenseReportData):
        self.data = data

    @abstractmethod
    def rows(self) -> list[list[Cell]]:
        """The table's rows, in the order of `columns`."""

    def document(self) -> ReportDocument:
        data = self.data
        if data.date_from and data.date_to:
            period = f"{day(data.date_from)} to {day(data.date_to)}"
        elif data.date_from:
            period = f"From {day(data.date_from)}"
        elif data.date_to:
            period = f"Up to {day(data.date_to)}"
        else:
            period = "All dates"
        count = len(data.expenses)
        return ReportDocument(
            title=self.title,
            author=data.owner_name,
            details=[
                f"{data.owner_name} | Generated {day(data.generated_on)}",
                f"{period} | {data.category or 'All categories'}",
            ],
            summary=f"{count} expense{'' if count == 1 else 's'}, {money(data.total)} in total",
            columns=self.columns,
            rows=self.rows(),
            empty_text="No expenses match these filters.",
            total=data.total,
        )
