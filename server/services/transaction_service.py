from decimal import Decimal
from typing import Sequence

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
from services.exceptions import NotFoundError
from services.pagination import paginate

ZERO = Decimal("0.00")


class TransactionService:
    def __init__(self, transactions: TransactionRepository):
        self.transactions = transactions

    def list(self, user_id: int, skip: int = 0, limit: int = 100) -> Sequence[Transaction]:
        return self.transactions.list_for_user(user_id, skip=skip, limit=limit)

    def page(
        self,
        user_id: int,
        params: PageParams,
        type: TransactionType | None = None,
        category: str | None = None,
    ) -> Page[TransactionResponse]:
        return paginate(
            self.transactions,
            params,
            lambda rows: [TransactionResponse.model_validate(t) for t in rows],
            user_id=user_id,
            type=type,
            category=category,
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
        return self.transactions.add(Transaction(user_id=user_id, **data.model_dump()))

    def update(self, transaction_id: int, user_id: int, data: TransactionUpdate) -> Transaction:
        transaction = self.get(transaction_id, user_id)
        values = data.model_dump(exclude_unset=True, exclude_none=True)
        return self.transactions.update(transaction, values)

    def delete(self, transaction_id: int, user_id: int) -> None:
        self.transactions.delete(self.get(transaction_id, user_id))

    def clear(self, user_id: int) -> None:
        self.transactions.delete_all_for_user(user_id)
