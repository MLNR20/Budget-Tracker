from schemas.access import AccountResponse
from services.reports.listing import ListPdfReport


class AccountListReport(ListPdfReport):
    title = "Accounts"
    columns = ["Name", "Email", "Role", "Created", "Status"]
    widths = [0.23, 0.37, 0.12, 0.16, 0.12]

    def row(self, item: AccountResponse) -> list[str]:
        return [
            f"{item.first_name} {item.last_name}",
            item.email,
            item.role or "None",
            self.created(item),
            "Active" if item.is_active else "Deleted",
        ]
