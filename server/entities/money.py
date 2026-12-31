"""What transactions have done to each card, bank and budget.

Nothing is deducted from a stored number. A card or bank keeps the balance it started with and a
budget the amount put in it; these sums are added on when the row is read, so editing or deleting
a transaction can never leave a balance out of step.
"""
from decimal import Decimal

from sqlalchemy import Numeric, case, func, select, type_coerce
from sqlalchemy.orm import column_property

from entities.bank import Bank
from entities.budget import Budget
from entities.card import Card
from entities.transaction import Transaction, TransactionType

ZERO = Decimal("0.00")

# A transaction's effect on the money it was paid from: income adds, an expense takes away.
SIGNED_AMOUNT = case(
    (Transaction.type == TransactionType.income, Transaction.amount), else_=-Transaction.amount
)


def _total(expression, *where):
    return (
        select(type_coerce(func.coalesce(func.sum(expression), 0), Numeric(12, 2)))
        .where(*where)
        .correlate_except(Transaction)
        .scalar_subquery()
    )


def money(value) -> Decimal:
    return Decimal(str(value or 0)).quantize(ZERO)


Card.net = column_property(_total(SIGNED_AMOUNT, Transaction.card_id == Card.id))
Bank.net = column_property(_total(SIGNED_AMOUNT, Transaction.bank_id == Bank.id))
Budget.expenses = column_property(
    _total(
        Transaction.amount,
        Transaction.budget_id == Budget.id,
        Transaction.type == TransactionType.expense,
    )
)
