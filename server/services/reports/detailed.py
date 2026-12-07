from reportlab.platypus import Flowable

from services.reports.base import ExpensePdfReport, day, money


class DetailedExpenseReport(ExpensePdfReport):
    """Every expense on its own row, oldest first."""

    title = "Expense Report"

    def body(self) -> list[Flowable]:
        rows = [
            [day(e.spent_on), e.description, e.category, money(e.amount)]
            for e in self.data.expenses
        ]
        return [
            self.table(
                ["Date", "Description", "Category", "Amount"],
                rows,
                [0.16, 0.45, 0.19, 0.20],
                money(self.data.total),
            )
        ]
