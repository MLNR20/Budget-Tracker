from uuid import UUID
from datetime import datetime, time, timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

from config import APP_TIMEZONE
from entities.budget import Budget
from entities.budget_limit import BudgetLimit
from repositories.budget_limit_repository import BudgetLimitRepository
from repositories.budget_repository import BudgetRepository
from schemas.budget_limit import BudgetLimitResponse
from services.category_service import CategoryService
from services.clock import local_date
from services.exceptions import BusinessRuleError, NotFoundError

ZERO = Decimal("0.00")


def month_of(moment: datetime) -> tuple[datetime, datetime]:
    """The calendar month (in APP_TIMEZONE) holding `moment`, as stored UTC times [start, end)."""
    zone = ZoneInfo(APP_TIMEZONE)
    first = local_date(moment, zone).replace(day=1)
    after = first.replace(year=first.year + first.month // 12, month=first.month % 12 + 1)
    return tuple(datetime.combine(d, time(), zone).astimezone(timezone.utc) for d in (first, after))


class BudgetLimitService:
    """Monthly limits per category inside a budget."""

    def __init__(
        self,
        limits: BudgetLimitRepository,
        budgets: BudgetRepository,
        categories: CategoryService,
    ):
        self.limits = limits
        self.budgets = budgets
        self.categories = categories

    def budget(self, budget_id: UUID, user_id: UUID) -> Budget:
        budget = self.budgets.get_for_user(budget_id, user_id)
        if budget is None:
            raise NotFoundError("Budget not found")
        return budget

    def list(self, budget_id: UUID, user_id: UUID) -> list[BudgetLimitResponse]:
        self.budget(budget_id, user_id)
        start, end = month_of(datetime.now(timezone.utc))
        result = []
        for limit, category in self.limits.with_names(budget_id):
            spent = self.limits.spent(budget_id, limit.category_id, start, end).quantize(ZERO)
            result.append(
                BudgetLimitResponse(
                    category_id=limit.category_id, category=category, amount=limit.amount,
                    spent=spent, remaining=limit.amount - spent,
                )
            )
        return result

    def set(self, budget_id: UUID, user_id: UUID, category_id: UUID, amount: Decimal) -> None:
        self.budget(budget_id, user_id)
        self.categories.get(category_id, user_id)  # someone else's category is "not found"
        existing = self.limits.find(budget_id, category_id)
        if existing is None:
            self.limits.add(BudgetLimit(budget_id=budget_id, category_id=category_id, amount=amount))
        else:
            self.limits.update(existing, {"amount": amount})

    def remove(self, budget_id: UUID, user_id: UUID, category_id: UUID) -> None:
        self.budget(budget_id, user_id)
        limit = self.limits.find(budget_id, category_id)
        if limit is None:
            raise NotFoundError("Limit not found")
        self.limits.delete(limit)

    def ensure_within(
        self,
        budget: Budget,
        category_id: UUID | None,
        category: str,
        amount: Decimal,
        moment: datetime,
        excluding: int | None = None,
    ) -> None:
        """Refuse an expense that would take the category past its limit for that month."""
        limit = self.limits.find(budget.id, category_id, lock=True) if category_id else None
        if limit is None:
            return
        start, end = month_of(moment)
        spent = self.limits.spent(budget.id, category_id, start, end, excluding)
        if spent + amount <= limit.amount:
            return
        left = max(limit.amount - spent, ZERO)
        month = local_date(moment, ZoneInfo(APP_TIMEZONE)).strftime("%B %Y")
        raise BusinessRuleError(
            f"Over the limit: {category} in {budget.name} is limited to ₱{limit.amount:,.2f} a month, "
            f"and ₱{left:,.2f} is left for {month}.",
            field="amount",
        )
