from uuid import UUID

from sqlalchemy import select

from entities.debt import Debt
from entities.debtor import Debtor
from repositories.base import BaseRepository

# The debtor's name, for sorting and searching debts by it.
_debtor_name = (
    select(Debtor.first_name + " " + Debtor.last_name)
    .where(Debtor.id == Debt.debtor_id)
    .scalar_subquery()
)


class DebtRepository(BaseRepository[Debt]):
    model = Debt
    sortable = {
        "debtor": _debtor_name,
        "date": Debt.borrowed_date,
        "description": Debt.description,
        "amount": Debt.amount,
        "status": Debt.status,
    }
    searchable = (Debt.description, _debtor_name)
    default_order = (Debt.borrowed_date.desc(), Debt.id.desc())  # latest first
    dated = "date"

    def get_for_user(self, debt_id: UUID, user_id: UUID) -> Debt | None:
        return self.first(id=debt_id, user_id=user_id)
