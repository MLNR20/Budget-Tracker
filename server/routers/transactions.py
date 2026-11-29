from fastapi import APIRouter, Query, status

from dependencies import CurrentUser, Paging, TransactionSvc
from entities.transaction import TransactionType
from schemas import (
    Page,
    TransactionCreate,
    TransactionResponse,
    TransactionSummary,
    TransactionUpdate,
)

router = APIRouter(prefix="/transactions", tags=["transactions"])


@router.post("", response_model=TransactionResponse, status_code=status.HTTP_201_CREATED)
def create_transaction(data: TransactionCreate, current_user: CurrentUser, service: TransactionSvc):
    return service.create(current_user.id, data)


@router.get("", response_model=list[TransactionResponse])
def list_transactions(
    current_user: CurrentUser,
    service: TransactionSvc,
    skip: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=1000),
):
    """Newest first."""
    return service.list(current_user.id, skip=skip, limit=limit)


@router.get("/paged", response_model=Page[TransactionResponse])
def page_transactions(
    current_user: CurrentUser,
    service: TransactionSvc,
    paging: Paging,
    type: TransactionType | None = None,
    category: str | None = Query(None, max_length=50),
):
    """Newest first unless `sort_by` is given: date, description, category, type or amount."""
    return service.page(current_user.id, paging, type=type, category=category)


@router.get("/summary", response_model=TransactionSummary)
def summarize_transactions(current_user: CurrentUser, service: TransactionSvc):
    """Income, expenses and balance over all transactions."""
    return service.summary(current_user.id)


@router.patch("/{transaction_id}", response_model=TransactionResponse)
def update_transaction(
    transaction_id: int,
    data: TransactionUpdate,
    current_user: CurrentUser,
    service: TransactionSvc,
):
    return service.update(transaction_id, current_user.id, data)


@router.delete("/{transaction_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_transaction(transaction_id: int, current_user: CurrentUser, service: TransactionSvc):
    service.delete(transaction_id, current_user.id)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
def clear_transactions(current_user: CurrentUser, service: TransactionSvc):
    """Delete all of the current user's transactions."""
    service.clear(current_user.id)
