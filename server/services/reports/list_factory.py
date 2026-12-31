import enum

from services.reports.account_list import AccountListReport
from services.reports.expense_list import ExpenseListReport
from services.reports.listing import ListReport, ListReportData
from services.reports.role_list import RoleListReport


class ListReportType(str, enum.Enum):
    accounts = "accounts"
    roles = "roles"
    expenses = "expenses"


class ListReportFactory:
    """The one place that knows which class builds which list.

    To export another list: subclass ListReport, add a member to ListReportType and register
    the class here.
    """

    _reports: dict[ListReportType, type[ListReport]] = {
        ListReportType.accounts: AccountListReport,
        ListReportType.roles: RoleListReport,
        ListReportType.expenses: ExpenseListReport,
    }

    @classmethod
    def create(cls, report_type: ListReportType, data: ListReportData) -> ListReport:
        return cls._reports[report_type](data)
