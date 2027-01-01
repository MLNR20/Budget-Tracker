from datetime import date, timedelta
from uuid import UUID

from entities.debt import Debt, DebtStatus
from repositories.debt_repository import DebtRepository
from repositories.debtor_repository import DebtorRepository
from schemas import DebtCreate, DebtResponse, DebtUpdate, Page, PageParams
from services.clock import local_today
from services.exceptions import BusinessRuleError, NotFoundError
from services.pagination import PaginationService


class DebtService:
    """What the user's debtors have borrowed."""

    def __init__(self, debts: DebtRepository, debtors: DebtorRepository):
        self.debts = debts
        self.debtors = debtors

    def get(self, debt_id: UUID, user_id: UUID) -> Debt:
        debt = self.debts.get_for_user(debt_id, user_id)
        if debt is None:
            raise NotFoundError("Debt not found")
        return debt

    def page(
        self, user_id: UUID, params: PageParams, status: DebtStatus | None = None,
        debtor_id: UUID | None = None,
    ) -> Page[DebtResponse]:
        filters = {"status": status, "debtor_id": debtor_id}
        return PaginationService(self.debts, DebtResponse).page(params, user_id=user_id, **filters)

    def create(self, user_id: UUID, data: DebtCreate) -> Debt:
        self._ensure_own_debtor(data.debtor_id, user_id)
        self._ensure_past(data.borrowed_date)
        return self.debts.add(Debt(user_id=user_id, **data.model_dump()))

    def update(self, debt_id: UUID, user_id: UUID, data: DebtUpdate) -> Debt:
        debt = self.get(debt_id, user_id)
        values = data.model_dump(exclude_unset=True, exclude_none=True)
        if "debtor_id" in values:
            self._ensure_own_debtor(values["debtor_id"], user_id)
        if "borrowed_date" in values:
            self._ensure_past(values["borrowed_date"])
        return self.debts.update(debt, values)

    def delete(self, debt_id: UUID, user_id: UUID) -> None:
        self.debts.delete(self.get(debt_id, user_id))

    def _ensure_own_debtor(self, debtor_id: UUID, user_id: UUID) -> None:
        if self.debtors.get_for_user(debtor_id, user_id) is None:
            raise NotFoundError("Debtor not found", field="debtor_id")

    @staticmethod
    def _ensure_past(day: date) -> None:
        # A day's slack: the user's calendar may be ahead of the app's timezone.
        if day > local_today() + timedelta(days=1):
            raise BusinessRuleError("The date can't be in the future.", field="borrowed_date")
        if day < date(1900, 1, 1):
            raise BusinessRuleError("Enter a date from 1900 onwards.", field="borrowed_date")
