"""Every page of the app, in sidebar order. This is the one place a new page is declared.

Each key matches a `data-view` button in client/index.html (the smoke test checks they agree). On
startup the registry is copied into the `pages` table, and a page that is new there is granted to the
User role.
"""
from dataclasses import dataclass

ACTIONS = ("view", "create", "edit", "delete")


@dataclass(frozen=True)
class PageSpec:
    key: str
    name: str
    actions: tuple[str, ...] = ACTIONS  # the permissions that mean something on this page
    admin_only: bool = False  # never granted to other roles
    core: bool = False  # everyone signed in keeps it: it can't be deleted or restricted

    @property
    def locked(self) -> bool:
        """Can't be soft deleted or granted."""
        return self.admin_only or self.core


PAGES: tuple[PageSpec, ...] = (
    PageSpec("dashboard", "Dashboard", actions=("view", "delete")),
    PageSpec("analytics", "Analytics", actions=("view",)),
    PageSpec("transactions", "Transactions"),
    PageSpec("recurring", "Recurring"),
    PageSpec("categories", "Categories"),
    PageSpec("budgets", "Budgets"),
    PageSpec("cards", "Cards"),
    PageSpec("banks", "Banks"),
    PageSpec("debtors", "Debtors"),
    PageSpec("debts", "Debts"),
    PageSpec("goals", "Goals"),
    PageSpec("expenses", "Expenses", actions=("view",), admin_only=True),
    PageSpec("accounts", "Users", admin_only=True),
    PageSpec("roles", "Roles", admin_only=True),
    PageSpec("pages", "Pages", admin_only=True),
    PageSpec("audit", "Audit logs", actions=("view",), admin_only=True),
    PageSpec("profile", "Profile", core=True),
)

PAGES_BY_KEY = {spec.key: spec for spec in PAGES}
