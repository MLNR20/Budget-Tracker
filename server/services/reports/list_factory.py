import enum

from services.reports.account_list import AccountListReport
from services.reports.listing import ListPdfReport, ListReportData
from services.reports.role_list import RoleListReport


class ListReportType(str, enum.Enum):
    accounts = "accounts"
    roles = "roles"


class ListReportFactory:
    """The one place that knows which class prints which list.

    To print another list: subclass ListPdfReport, add a member to ListReportType and register
    the class here.
    """

    _reports: dict[ListReportType, type[ListPdfReport]] = {
        ListReportType.accounts: AccountListReport,
        ListReportType.roles: RoleListReport,
    }

    @classmethod
    def create(cls, report_type: ListReportType, data: ListReportData) -> ListPdfReport:
        return cls._reports[report_type](data)
