from uuid import UUID
from decimal import Decimal
from typing import Sequence

from entities.budget import Budget
from repositories import BudgetRepository, CardRepository, GoalBudgetRepository
from schemas import (
    BudgetCreate,
    BudgetOption,
    BudgetResponse,
    BudgetUpdate,
    BudgetWithCards,
    CardResponse,
    Page,
    PageParams,
)
from services.exceptions import BusinessRuleError, NotFoundError
from services.pagination import PaginationService

ZERO = Decimal("0.00")


class BudgetService:
    def __init__(
        self, budgets: BudgetRepository, cards: CardRepository, links: GoalBudgetRepository
    ):
        self.budgets = budgets
        self.cards = cards
        self.links = links

    def get(self, budget_id: UUID, user_id: UUID) -> Budget:
        budget = self.budgets.get_for_user(budget_id, user_id)
        if budget is None:
            raise NotFoundError("Budget not found")
        return budget

    def list(self, user_id: UUID, skip: int = 0, limit: int = 100) -> Sequence[Budget]:
        return self.budgets.list_for_user(user_id, skip=skip, limit=limit)

    def page(self, user_id: UUID, params: PageParams) -> Page[BudgetWithCards]:
        """Budgets with their cards, so a page can be drawn without fetching every card."""

        def with_cards(rows: Sequence[Budget]):
            items = []
            for budget in rows:
                cards = self.cards.list_for_user(user_id, budget_id=budget.id, limit=1000)
                items.append(
                    BudgetWithCards(
                        **BudgetResponse.model_validate(budget).model_dump(),
                        cards=[CardResponse.model_validate(c) for c in cards],
                    )
                )
            return items

        return PaginationService(self.budgets).page(params, with_cards, user_id=user_id)

    def options(self, user_id: UUID):
        """Every budget in brief: what's split into cards and which goal it funds."""
        allocated = self.cards.allocated_by_budget(user_id)
        goal_of = {link.budget_id: link.goal_id for link in self.links.list_for_user(user_id)}
        return [
            BudgetOption(
                id=b.id,
                name=b.name,
                current_amount=b.current_amount,
                allocated=allocated.get(b.id, ZERO).quantize(ZERO),
                goal_id=goal_of.get(b.id),
            )
            for b in self.budgets.list_for_user(user_id, limit=5000)
        ]

    def create(self, user_id: UUID, data: BudgetCreate) -> Budget:
        return self.budgets.add(Budget(user_id=user_id, **data.model_dump()))

    def update(self, budget_id: UUID, user_id: UUID, data: BudgetUpdate) -> Budget:
        budget = self.get(budget_id, user_id)
        values = data.model_dump(exclude_unset=True, exclude_none=True)
        if "current_amount" in values:
            allocated = self.cards.allocated_total(budget.id)
            if values["current_amount"] < allocated:
                raise BusinessRuleError(
                    f"Budget can't drop below the {allocated} already split into cards", field="current_amount"
                )
        return self.budgets.update(budget, values)

    def delete(self, budget_id: UUID, user_id: UUID) -> None:
        """Hard delete; the budget's cards are removed with it."""
        self.budgets.delete(self.get(budget_id, user_id))
