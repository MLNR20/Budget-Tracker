from schemas.access import RoleResponse
from services.reports.listing import ListPdfReport


class RoleListReport(ListPdfReport):
    title = "Roles"
    columns = ["Role", "Description", "Created", "Status"]
    widths = [0.16, 0.56, 0.16, 0.12]

    def row(self, item: RoleResponse) -> list[str]:
        return [
            item.name,
            item.description,
            self.created(item),
            "Active" if item.is_active else "Deleted",
        ]
