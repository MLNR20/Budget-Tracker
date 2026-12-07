from collections import defaultdict
from decimal import Decimal

from reportlab.platypus import Flowable

from services.reports.base import ExpensePdfReport, money


class CategoryExpenseReport(ExpensePdfReport):
    """Totals per category, biggest first."""

    title = "Expenses by Category"

    def body(self) -> list[Flowable]:
        totals: dict[str, Decimal] = defaultdict(Decimal)
        counts: dict[str, int] = defaultdict(int)
        for e in self.data.expenses:
            totals[e.category] += e.amount
            counts[e.category] += 1

        grand_total = self.data.total
        rows = [
            [name, str(counts[name]), f"{total / grand_total:.1%}", money(total)]
            for name, total in sorted(totals.items(), key=lambda item: (-item[1], item[0]))
        ]
        return [
            self.table(
                ["Category", "Expenses", "Share", "Amount"],
                rows,
                [0.46, 0.16, 0.16, 0.22],
                money(grand_total),
            )
        ]
