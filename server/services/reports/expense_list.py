from schemas.expense import ExpenseResponse
from services.reports.document import Cell, Column
from services.reports.listing import ListReport


class ExpenseListReport(ListReport):
    """Everyone's expenses, as the admin's Expenses page lists them."""

    title = "Expenses"
    columns = [
        Column("Date", 0.14),
        Column("User", 0.20),
        Column("Email", 0.24),
        Column("Description", 0.19),
        Column("Category", 0.11),
        Column("Amount", 0.12, "PHP"),
    ]

    def row(self, item: ExpenseResponse) -> list[Cell]:
        return [
            self.created(item),
            item.user_name,
            item.user_email,
            item.description,
            item.category,
            item.amount,
        ]
