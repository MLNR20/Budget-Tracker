from uuid import UUID
from decimal import Decimal
from typing import Sequence

from entities.budget import Budget
from entities.card import Card
from repositories import BankRepository, BudgetRepository, CardRepository
from schemas import CardCreate, CardResponse, CardUpdate, CardWithBudget, Page, PageParams
from services.exceptions import BusinessRuleError, NotFoundError
from services.pagination import PaginationService


class CardService:
    """Splits a budget into cards. The cards of a budget can't add up to more than it holds."""

    def __init__(self, cards: CardRepository, budgets: BudgetRepository, banks: BankRepository):
        self.cards = cards
        self.budgets = budgets
        self.banks = banks

    def get(self, card_id: UUID, user_id: UUID) -> Card:
        card = self.cards.get_for_user(card_id, user_id)
        if card is None:
            raise NotFoundError("Card not found")
        return card

    def list(
        self, user_id: UUID, budget_id: UUID | None = None, skip: int = 0, limit: int = 100
    ) -> Sequence[Card]:
        return self.cards.list_for_user(user_id, budget_id=budget_id, skip=skip, limit=limit)

    def page(
        self, user_id: UUID, params: PageParams, budget_id: UUID | None = None
    ) -> Page[CardWithBudget]:
        def with_budget(rows: Sequence[Card]):
            items = []
            for card in rows:
                budget = self.budgets.get(card.budget_id)
                items.append(
                    CardWithBudget(
                        **CardResponse.model_validate(card).model_dump(),
                        budget_name=budget.name,
                        budget_amount=budget.current_amount,
                        bank_name=card.bank.name if card.bank else None,
                    )
                )
            return items

        return PaginationService(self.cards).page(
            params, with_budget, user_id=user_id, budget_id=budget_id
        )

    def create(self, user_id: UUID, data: CardCreate) -> Card:
        budget = self.budgets.get_for_user(data.budget_id, user_id)
        if budget is None:
            raise NotFoundError("Budget not found", field="budget_id")
        self._ensure_own_bank(data.bank_id, user_id)
        self._ensure_fits(budget, data.amount)
        return self.cards.add(Card(user_id=user_id, **data.model_dump()))

    def update(self, card_id: UUID, user_id: UUID, data: CardUpdate) -> Card:
        card = self.get(card_id, user_id)
        values = data.model_dump(exclude_unset=True)
        # A null bank unlinks it; for every other field null means "leave as it is".
        values = {k: v for k, v in values.items() if v is not None or k == "bank_id"}
        self._ensure_own_bank(values.get("bank_id"), user_id)
        if "amount" in values:
            budget = self.budgets.get(card.budget_id)
            self._ensure_fits(budget, values["amount"], exclude_card_id=card.id)
        return self.cards.update(card, values)

    def delete(self, card_id: UUID, user_id: UUID) -> None:
        """Deleting a card frees its amount back to the budget."""
        self.cards.delete(self.get(card_id, user_id))

    def _ensure_own_bank(self, bank_id: UUID | None, user_id: UUID) -> None:
        if bank_id is not None and self.banks.get_for_user(bank_id, user_id) is None:
            raise NotFoundError("Bank not found", field="bank_id")

    def _ensure_fits(
        self, budget: Budget, amount: Decimal, exclude_card_id: UUID | None = None
    ) -> None:
        allocated = self.cards.allocated_total(budget.id, exclude_card_id)
        if allocated + amount > budget.current_amount:
            remaining = budget.current_amount - allocated
            raise BusinessRuleError(
                f"Not enough left in budget to split: {remaining} available, {amount} requested", field="amount"
            )
