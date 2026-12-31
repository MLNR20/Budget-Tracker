from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo
from typing import Sequence

from config import APP_TIMEZONE
from entities.base_entity import utc_now
from entities.transaction import Transaction, TransactionType
from repositories import TransactionRepository
from schemas import (
    Page,
    PageParams,
    TransactionCreate,
    TransactionResponse,
    TransactionSummary,
    TransactionUpdate,
)
from services.budget_limit_service import BudgetLimitService, month_of
from services.category_service import CategoryService
from services.clock import local_date, local_today, moment_of
from services.exceptions import BusinessRuleError, NotFoundError
from services.pagination import PaginationService

ZERO = Decimal("0.00")


class TransactionService:
    def __init__(
        self,
        transactions: TransactionRepository,
        categories: CategoryService,
        limits: BudgetLimitService,
    ):
        self.transactions = transactions
        self.categories = categories
        self.limits = limits

    def list(self, user_id: int, skip: int = 0, limit: int = 100) -> Sequence[Transaction]:
        return self.transactions.list_for_user(user_id, skip=skip, limit=limit)

    def page(
        self,
        user_id: int,
        params: PageParams,
        type: TransactionType | None = None,
        category: str | None = None,
    ) -> Page[TransactionResponse]:
        return PaginationService(self.transactions, TransactionResponse).page(
            params, user_id=user_id, type=type, category=category
        )

    def summary(self, user_id: int) -> TransactionSummary:
        totals = {
            kind: (total, count)
            for kind, total, count in self.transactions.totals_for_user(user_id)
        }
        income, income_count = totals.get(TransactionType.income, (ZERO, 0))
        expenses, expense_count = totals.get(TransactionType.expense, (ZERO, 0))
        return TransactionSummary(
            income=income.quantize(ZERO),
            expenses=expenses.quantize(ZERO),
            balance=(income - expenses).quantize(ZERO),
            count=income_count + expense_count,
            categories=self.transactions.categories_for_user(user_id),
        )

    def get(self, transaction_id: int, user_id: int) -> Transaction:
        transaction = self.transactions.get_for_user(transaction_id, user_id)
        if transaction is None:
            raise NotFoundError("Transaction not found")
        return transaction

    def create(self, user_id: int, data: TransactionCreate) -> Transaction:
        values = data.model_dump(exclude={"category", "transaction_date"})
        category = self.categories.resolve(user_id, data.category)
        when = self._moment(data.transaction_date) if data.transaction_date else utc_now()
        if data.budget_id is not None:
            budget = self._budget_for(data.type, data.budget_id, user_id)
            self.limits.ensure_within(budget, category.id, category.name, data.amount, when)
        return self.transactions.add(
            Transaction(
                user_id=user_id, category=category.name, category_id=category.id,
                transaction_date=when, **values,
            )
        )

    def update(self, transaction_id: int, user_id: int, data: TransactionUpdate) -> Transaction:
        transaction = self.get(transaction_id, user_id)
        values = data.model_dump(exclude_unset=True, exclude_none=True)

        # Only a changed category is looked up, so an old one that has been deleted can stay.
        name = values.pop("category", None)
        if name is not None and name.lower() != transaction.category.lower():
            category = self.categories.resolve(user_id, name)
            values.update(category=category.name, category_id=category.id)

        # An unchanged day keeps its time of day, so the list's order doesn't shift.
        day = values.pop("transaction_date", None)
        if day is not None and day != local_date(transaction.transaction_date, ZoneInfo(APP_TIMEZONE)):
            values["transaction_date"] = self._moment(day)
        if "budget_id" in data.model_fields_set:  # null takes it out of its budget
            values["budget_id"] = data.budget_id
        self._check_limit(transaction, values, user_id)
        return self.transactions.update(transaction, values)

    def delete(self, transaction_id: int, user_id: int) -> None:
        self.transactions.delete(self.get(transaction_id, user_id))

    def clear(self, user_id: int) -> None:
        self.transactions.delete_all_for_user(user_id)

    def _budget_for(self, type: TransactionType, budget_id: int, user_id: int):
        budget = self.limits.budget(budget_id, user_id)
        if type is not TransactionType.expense:
            raise BusinessRuleError("Only expenses can be taken from a budget.", field="budget_id")
        return budget

    def _check_limit(self, transaction: Transaction, values: dict, user_id: int) -> None:
        """Check an edit against the limit, but only if it adds to what a month has used: an
        expense already over a lowered limit can still be renamed or reduced."""
        def after(field: str):
            return values[field] if field in values else getattr(transaction, field)

        if after("budget_id") is None:
            return
        budget = self._budget_for(after("type"), after("budget_id"), user_id)
        same_bucket = (
            transaction.type is TransactionType.expense
            and after("budget_id") == transaction.budget_id
            and after("category_id") == transaction.category_id
            and month_of(after("transaction_date")) == month_of(transaction.transaction_date)
        )
        if same_bucket and after("amount") <= transaction.amount:
            return
        self.limits.ensure_within(
            budget, after("category_id"), after("category"), after("amount"),
            after("transaction_date"), excluding=transaction.id,
        )

    @staticmethod
    def _moment(day: date) -> datetime:
        """The time to store for the day a user picked."""
        # A day's slack: the user's calendar may be ahead of APP_TIMEZONE.
        if day > local_today() + timedelta(days=1):
            raise BusinessRuleError("The date can't be in the future.", field="transaction_date")
        if day < date(1900, 1, 1):
            raise BusinessRuleError("Enter a date from 1900 onwards.", field="transaction_date")
        return moment_of(day)
