from uuid import UUID
from fastapi import APIRouter, Query, status

from dependencies import CardSvc, CurrentUser, Paging, allow
from schemas import CardCreate, CardResponse, CardUpdate, CardWithBudget, Page

router = APIRouter(prefix="/cards", tags=["cards"])


@router.post(
    "", response_model=CardResponse, status_code=status.HTTP_201_CREATED,
    dependencies=[allow("cards:create", "budgets:edit")],
)
def create_card(data: CardCreate, current_user: CurrentUser, service: CardSvc):
    """Split part of a budget into a new card."""
    return service.create(current_user.id, data)


@router.get("", response_model=list[CardResponse], dependencies=[allow("cards:view")])
def list_cards(
    current_user: CurrentUser,
    service: CardSvc,
    budget_id: UUID | None = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
):
    return service.list(current_user.id, budget_id=budget_id, skip=skip, limit=limit)


@router.get(
    "/paged", response_model=Page[CardWithBudget],
    dependencies=[allow("cards:view", "dashboard:view", "analytics:view")],
)
def page_cards(
    current_user: CurrentUser, service: CardSvc, paging: Paging, budget_id: UUID | None = None
):
    """`sort_by`: name, amount or date."""
    return service.page(current_user.id, paging, budget_id=budget_id)


@router.get("/{card_id}", response_model=CardResponse, dependencies=[allow("cards:view")])
def read_card(card_id: UUID, current_user: CurrentUser, service: CardSvc):
    return service.get(card_id, current_user.id)


@router.patch("/{card_id}", response_model=CardResponse, dependencies=[allow("cards:edit")])
def update_card(card_id: UUID, data: CardUpdate, current_user: CurrentUser, service: CardSvc):
    return service.update(card_id, current_user.id, data)


@router.delete(
    "/{card_id}", status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[allow("cards:delete", "budgets:edit")],
)
def delete_card(card_id: UUID, current_user: CurrentUser, service: CardSvc):
    """Deleting a card frees its amount back to the budget."""
    service.delete(card_id, current_user.id)
