from collections import defaultdict
from decimal import Decimal

from services.reports.base import ExpenseReport
from services.reports.document import Cell, Column, Share


class CategoryExpenseReport(ExpenseReport):
    """Totals per category, biggest first."""

    title = "Expenses by Category"
    columns = [
        Column("Category", 0.46),
        Column("Expenses", 0.16),
        Column("Share", 0.16, "%"),
        Column("Amount", 0.22, "PHP"),
    ]

    def rows(self) -> list[list[Cell]]:
        totals: dict[str, Decimal] = defaultdict(Decimal)
        counts: dict[str, int] = defaultdict(int)
        for e in self.data.expenses:
            totals[e.category] += e.amount
            counts[e.category] += 1

        grand_total = self.data.total
        return [
            [name, counts[name], Share(total / grand_total), total]
            for name, total in sorted(totals.items(), key=lambda item: (-item[1], item[0]))
        ]
