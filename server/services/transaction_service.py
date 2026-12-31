from uuid import UUID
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
from services.funds_service import FundsService
from services.pagination import PaginationService

ZERO = Decimal("0.00")


class TransactionService:
    def __init__(
        self,
        transactions: TransactionRepository,
        categories: CategoryService,
        limits: BudgetLimitService,
        funds: FundsService,
    ):
        self.transactions = transactions
        self.categories = categories
        self.limits = limits
        self.funds = funds

    def list(self, user_id: UUID, skip: int = 0, limit: int = 100) -> Sequence[Transaction]:
        return self.transactions.list_for_user(user_id, skip=skip, limit=limit)

    def page(
        self,
        user_id: UUID,
        params: PageParams,
        type: TransactionType | None = None,
        category: str | None = None,
    ) -> Page[TransactionResponse]:
        return PaginationService(self.transactions, TransactionResponse).page(
            params, user_id=user_id, type=type, category=category
        )

    def summary(self, user_id: UUID) -> TransactionSummary:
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

    def get(self, transaction_id: UUID, user_id: UUID) -> Transaction:
        transaction = self.transactions.get_for_user(transaction_id, user_id)
        if transaction is None:
            raise NotFoundError("Transaction not found")
        return transaction

    def create(self, user_id: UUID, data: TransactionCreate) -> Transaction:
        values = data.model_dump(exclude={"category", "transaction_date"})
        category = self.categories.resolve(user_id, data.category)
        when = self._moment(data.transaction_date) if data.transaction_date else utc_now()
        card, bank = self._source(data.card_id, data.bank_id, user_id)
        if card is not None:
            values.update(bank_id=card.bank_id, budget_id=self._card_budget(card, data.type, data.budget_id))
        if card or bank:
            self.funds.ensure_covers(card or bank, self._effect(data.type, data.amount), ZERO)
        if values["budget_id"] is not None:
            budget = self._budget_for(data.type, values["budget_id"], user_id)
            self.limits.ensure_within(budget, category.id, category.name, data.amount, when)
        return self.transactions.add(
            Transaction(
                user_id=user_id, category=category.name, category_id=category.id,
                transaction_date=when, **values,
            )
        )

    def update(self, transaction_id: UUID, user_id: UUID, data: TransactionUpdate) -> Transaction:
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
        self._apply_source(transaction, data, values, user_id)
        self._check_limit(transaction, values, user_id)
        return self.transactions.update(transaction, values)

    def delete(self, transaction_id: UUID, user_id: UUID) -> None:
        self.transactions.delete(self.get(transaction_id, user_id))

    def clear(self, user_id: UUID) -> None:
        self.transactions.delete_all_for_user(user_id)

    def sources(self, user_id: UUID):
        return self.funds.options(user_id)

    def _source(self, card_id: UUID | None, bank_id: UUID | None, user_id: UUID):
        """(card, bank) a transaction is paid with: one of them, or neither."""
        card = self.funds.card(card_id, user_id) if card_id is not None else None
        if card is None:
            return None, self.funds.bank(bank_id, user_id) if bank_id is not None else None
        if bank_id is not None and bank_id != card.bank_id:
            raise BusinessRuleError("Pick the card or the bank, not both.", field="bank_id")
        return card, None

    @staticmethod
    def _effect(type: TransactionType, amount: Decimal) -> Decimal:
        return amount if type is TransactionType.income else -amount

    @staticmethod
    def _card_budget(card, type: TransactionType, budget_id: UUID | None) -> int | None:
        """The budget a card transaction counts against: the card's own, for expenses."""
        if type is not TransactionType.expense:
            return budget_id  # normally None; anything else is refused by _budget_for
        if budget_id is not None and budget_id != card.budget_id:
            raise BusinessRuleError(
                "That card belongs to another budget. Leave the budget as the card's.",
                field="budget_id",
            )
        return card.budget_id

    def _apply_source(
        self, transaction: Transaction, data: TransactionUpdate, values: dict, user_id: UUID
    ) -> None:
        """Work out what an edit leaves the transaction paid with, and check the money is there."""
        def after(field: str):
            return values[field] if field in values else getattr(transaction, field)

        if {"card_id", "bank_id"} & data.model_fields_set:
            card, bank = self._source(data.card_id, data.bank_id, user_id)
            values["card_id"] = card.id if card else None
            values["bank_id"] = card.bank_id if card else (bank.id if bank else None)

        card_id, bank_id = after("card_id"), after("bank_id")
        source = card = None
        if card_id is not None:
            source = card = self.funds.card(card_id, user_id)
        elif bank_id is not None:
            source = self.funds.bank(bank_id, user_id)

        if card is not None:
            sent = data.budget_id if "budget_id" in data.model_fields_set else None
            values["budget_id"] = self._card_budget(card, after("type"), sent)

        if source is None:
            return
        same = (
            transaction.card_id == card_id
            if card is not None
            else transaction.card_id is None and transaction.bank_id == bank_id
        )
        before = self._effect(transaction.type, transaction.amount) if same else ZERO
        self.funds.ensure_covers(source, self._effect(after("type"), after("amount")), before)

    def _budget_for(self, type: TransactionType, budget_id: UUID, user_id: UUID):
        budget = self.limits.budget(budget_id, user_id)
        if type is not TransactionType.expense:
            raise BusinessRuleError("Only expenses can be taken from a budget.", field="budget_id")
        return budget

    def _check_limit(self, transaction: Transaction, values: dict, user_id: UUID) -> None:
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
