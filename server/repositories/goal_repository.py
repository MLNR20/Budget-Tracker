from uuid import UUID
from typing import Sequence

from entities.goal import Goal
from repositories.base import BaseRepository


class GoalRepository(BaseRepository[Goal]):
    model = Goal
    sortable = {
        "name": Goal.name,
        "target_amount": Goal.target_amount,
        "target_date": Goal.target_date,
    }
    searchable = (Goal.name, Goal.plan)
    # Open goals first, soonest deadline first (goals without a deadline last).
    default_order = (Goal.is_achieved.asc(), Goal.target_date.asc().nulls_last(), Goal.id.asc())
    dated = "target_date"

    def get_for_user(self, goal_id: UUID, user_id: UUID) -> Goal | None:
        return self.first(id=goal_id, user_id=user_id)

    def list_for_user(self, user_id: UUID) -> Sequence[Goal]:
        """Open goals first, soonest deadline first (goals without a deadline last)."""
        return self.list(limit=500, order_by=self.default_order, user_id=user_id)
