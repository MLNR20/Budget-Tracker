from schemas.access import AccountResponse
from services.reports.document import Cell, Column
from services.reports.listing import ListReport


class AccountListReport(ListReport):
    title = "Users"
    columns = [
        Column("Name", 0.23),
        Column("Email", 0.37),
        Column("Role", 0.12),
        Column("Created", 0.16),
        Column("Status", 0.12),
    ]

    def row(self, item: AccountResponse) -> list[Cell]:
        return [
            f"{item.first_name} {item.last_name}",
            item.email,
            item.role or "None",
            self.created(item),
            "Active" if item.is_active else "Deleted",
        ]
