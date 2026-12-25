from services.reports.base import ExpenseReport
from services.reports.document import Cell, Column


class DetailedExpenseReport(ExpenseReport):
    """Every expense on its own row, oldest first."""

    title = "Expense Report"
    columns = [
        Column("Date", 0.16),
        Column("Description", 0.45),
        Column("Category", 0.19),
        Column("Amount", 0.20, "PHP"),
    ]

    def rows(self) -> list[list[Cell]]:
        return [[e.spent_on, e.description, e.category, e.amount] for e in self.data.expenses]
