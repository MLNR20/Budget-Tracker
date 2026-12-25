from schemas.access import RoleResponse
from services.reports.document import Cell, Column
from services.reports.listing import ListReport


class RoleListReport(ListReport):
    title = "Roles"
    columns = [
        Column("Role", 0.16),
        Column("Description", 0.56),
        Column("Created", 0.16),
        Column("Status", 0.12),
    ]

    def row(self, item: RoleResponse) -> list[Cell]:
        return [
            item.name,
            item.description,
            self.created(item),
            "Active" if item.is_active else "Deleted",
        ]
