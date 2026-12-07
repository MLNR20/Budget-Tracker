import enum

from services.reports.base import ExpensePdfReport, ExpenseReportData
from services.reports.category import CategoryExpenseReport
from services.reports.detailed import DetailedExpenseReport


class ExpenseReportType(str, enum.Enum):
    detailed = "detailed"
    category = "category"


class ExpenseReportFactory:
    """The one place that knows which class builds which report.

    To add a report: subclass ExpensePdfReport, add a member to ExpenseReportType and register
    the class here. The service and the API don't change.
    """

    _reports: dict[ExpenseReportType, type[ExpensePdfReport]] = {
        ExpenseReportType.detailed: DetailedExpenseReport,
        ExpenseReportType.category: CategoryExpenseReport,
    }

    @classmethod
    def create(cls, report_type: ExpenseReportType, data: ExpenseReportData) -> ExpensePdfReport:
        return cls._reports[report_type](data)
