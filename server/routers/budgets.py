from uuid import UUID
from fastapi import APIRouter, Query, status

from dependencies import BudgetLimitSvc, BudgetSvc, CurrentUser, Paging, allow
from schemas import (
    BudgetCreate,
    BudgetOption,
    BudgetResponse,
    BudgetUpdate,
    BudgetWithCards,
    Page,
)
from schemas.budget_limit import BudgetLimitResponse, BudgetLimitSet

router = APIRouter(prefix="/budgets", tags=["budgets"])


@router.post(
    "", response_model=BudgetResponse, status_code=status.HTTP_201_CREATED,
    dependencies=[allow("budgets:create")],
)
def create_budget(data: BudgetCreate, current_user: CurrentUser, service: BudgetSvc):
    return service.create(current_user.id, data)


@router.get(
    "", response_model=list[BudgetResponse],
    dependencies=[allow("budgets:view", "cards:view", "goals:view")],
)
def list_budgets(
    current_user: CurrentUser,
    service: BudgetSvc,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
):
    return service.list(current_user.id, skip=skip, limit=limit)


@router.get("/paged", response_model=Page[BudgetWithCards], dependencies=[allow("budgets:view")])
def page_budgets(current_user: CurrentUser, service: BudgetSvc, paging: Paging):
    """Each budget comes with its cards. `sort_by`: name, amount or date."""
    return service.page(current_user.id, paging)


@router.get(
    "/options", response_model=list[BudgetOption],
    dependencies=[allow("budgets:view", "cards:view", "goals:view", "transactions:view")],
)
def budget_options(current_user: CurrentUser, service: BudgetSvc):
    """All budgets in brief, for dropdowns."""
    return service.options(current_user.id)


@router.get("/{budget_id}", response_model=BudgetResponse, dependencies=[allow("budgets:view")])
def read_budget(budget_id: UUID, current_user: CurrentUser, service: BudgetSvc):
    return service.get(budget_id, current_user.id)


@router.patch("/{budget_id}", response_model=BudgetResponse, dependencies=[allow("budgets:edit")])
def update_budget(
    budget_id: UUID, data: BudgetUpdate, current_user: CurrentUser, service: BudgetSvc
):
    return service.update(budget_id, current_user.id, data)


@router.delete(
    "/{budget_id}", status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[allow("budgets:delete")],
)
def delete_budget(budget_id: UUID, current_user: CurrentUser, service: BudgetSvc):
    """Hard delete. The budget's cards are deleted with it."""
    service.delete(budget_id, current_user.id)


# ---- monthly limits per category ----


@router.get(
    "/{budget_id}/limits", response_model=list[BudgetLimitResponse],
    dependencies=[allow("budgets:view")],
)
def list_limits(budget_id: UUID, current_user: CurrentUser, service: BudgetLimitSvc):
    """Each limit with what this month has used of it."""
    return service.list(budget_id, current_user.id)


@router.put(
    "/{budget_id}/limits/{category_id}", status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[allow("budgets:edit")],
)
def set_limit(
    budget_id: UUID,
    category_id: UUID,
    data: BudgetLimitSet,
    current_user: CurrentUser,
    service: BudgetLimitSvc,
):
    service.set(budget_id, current_user.id, category_id, data.amount)


@router.delete(
    "/{budget_id}/limits/{category_id}", status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[allow("budgets:edit")],
)
def remove_limit(
    budget_id: UUID, category_id: UUID, current_user: CurrentUser, service: BudgetLimitSvc
):
    service.remove(budget_id, current_user.id, category_id)
