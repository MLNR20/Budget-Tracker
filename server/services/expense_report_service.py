from datetime import date, datetime, timedelta, timezone

from entities.transaction import TransactionType
from entities.user import User
from repositories import TransactionRepository
from services.clock import local_date
from services.exceptions import BusinessRuleError
from services.reports import (
    ExportedFile,
    ExporterFactory,
    ExportFormat,
    ExpenseLine,
    ExpenseReportData,
    ExpenseReportFactory,
    ExpenseReportType,
)


class ExpenseReportService:
    """Gathers a user's expenses and hands them to the report factory."""

    def __init__(self, transactions: TransactionRepository):
        self.transactions = transactions

    def export(
        self,
        user: User,
        report_type: ExpenseReportType,
        file_format: ExportFormat,
        category: str | None = None,
        date_from: date | None = None,
        date_to: date | None = None,
        tz_offset_minutes: int = 0,
    ) -> ExportedFile:
        """The report as a file. Dates are in the caller's timezone, as in analytics."""
        if date_from and date_to and date_from > date_to:
            raise BusinessRuleError("Start date must be on or before the end date", field="date_to")

        tz = timezone(timedelta(minutes=tz_offset_minutes))
        expenses = []
        for t in self.transactions.list_for_analytics(
            user.id, type=TransactionType.expense, category=category
        ):
            spent_on = local_date(t.transaction_date, tz)
            if (date_from and spent_on < date_from) or (date_to and spent_on > date_to):
                continue
            expenses.append(ExpenseLine(spent_on, t.description, t.category, t.amount))

        data = ExpenseReportData(
            owner_name=f"{user.first_name} {user.last_name}",
            generated_on=datetime.now(tz).date(),
            expenses=expenses,
            date_from=date_from,
            date_to=date_to,
            category=category,
        )
        report = ExpenseReportFactory.create(report_type, data)
        name = f"expenses-{report_type.value}-{data.generated_on}"
        return ExporterFactory.create(file_format).export(report.document(), name)
