from uuid import UUID
from typing import Sequence

from entities.budget import Budget
from repositories.base import BaseRepository


class BudgetRepository(BaseRepository[Budget]):
    model = Budget
    sortable = {
        "name": Budget.name,
        "amount": Budget.current_amount,
        "spent": Budget.expenses,
        "left": Budget.current_amount - Budget.expenses,
        "date": Budget.date_created,
    }
    searchable = (Budget.name,)

    def get_for_user(self, budget_id: UUID, user_id: UUID) -> Budget | None:
        return self.first(id=budget_id, user_id=user_id)

    def list_for_user(self, user_id: UUID, skip: int = 0, limit: int = 100) -> Sequence[Budget]:
        return self.list(skip=skip, limit=limit, user_id=user_id)
