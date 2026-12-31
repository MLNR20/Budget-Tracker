from uuid import UUID
from fastapi import APIRouter, Query, status

from dependencies import CurrentUser, Paging, TransactionSvc, allow
from entities.transaction import TransactionType
from schemas import (
    MoneySources,
    Page,
    TransactionCreate,
    TransactionResponse,
    TransactionSummary,
    TransactionUpdate,
)

router = APIRouter(prefix="/transactions", tags=["transactions"])


@router.post(
    "", response_model=TransactionResponse, status_code=status.HTTP_201_CREATED,
    dependencies=[allow("transactions:create")],
)
def create_transaction(data: TransactionCreate, current_user: CurrentUser, service: TransactionSvc):
    return service.create(current_user.id, data)


@router.get("", response_model=list[TransactionResponse], dependencies=[allow("transactions:view")])
def list_transactions(
    current_user: CurrentUser,
    service: TransactionSvc,
    skip: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=1000),
):
    """Newest first."""
    return service.list(current_user.id, skip=skip, limit=limit)


@router.get(
    "/paged", response_model=Page[TransactionResponse],
    dependencies=[allow("transactions:view", "dashboard:view")],
)
def page_transactions(
    current_user: CurrentUser,
    service: TransactionSvc,
    paging: Paging,
    type: TransactionType | None = None,
    category: str | None = Query(None, max_length=50),
):
    """Newest first unless `sort_by` is given: date, description, category, type or amount."""
    return service.page(current_user.id, paging, type=type, category=category)


@router.get(
    "/sources", response_model=MoneySources,
    dependencies=[allow("transactions:view", "dashboard:view")],
)
def transaction_sources(current_user: CurrentUser, service: TransactionSvc):
    """The cards and banks a transaction can be paid with, and what is left on each."""
    return service.sources(current_user.id)


@router.get(
    "/summary", response_model=TransactionSummary,
    dependencies=[allow("dashboard:view", "transactions:view")],
)
def summarize_transactions(current_user: CurrentUser, service: TransactionSvc):
    """Income, expenses and balance over all transactions."""
    return service.summary(current_user.id)


@router.patch(
    "/{transaction_id}", response_model=TransactionResponse,
    dependencies=[allow("transactions:edit")],
)
def update_transaction(
    transaction_id: UUID,
    data: TransactionUpdate,
    current_user: CurrentUser,
    service: TransactionSvc,
):
    return service.update(transaction_id, current_user.id, data)


@router.delete(
    "/{transaction_id}", status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[allow("transactions:delete", "dashboard:delete")],
)
def delete_transaction(transaction_id: UUID, current_user: CurrentUser, service: TransactionSvc):
    service.delete(transaction_id, current_user.id)


@router.delete(
    "", status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[allow("transactions:delete", "dashboard:delete")],
)
def clear_transactions(current_user: CurrentUser, service: TransactionSvc):
    """Delete all of the current user's transactions."""
    service.clear(current_user.id)
