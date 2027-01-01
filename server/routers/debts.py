from uuid import UUID

from fastapi import APIRouter, status

from dependencies import CurrentUser, DebtSvc, Paging, allow
from entities.debt import DebtStatus
from schemas import DebtCreate, DebtResponse, DebtUpdate, Page

router = APIRouter(prefix="/debts", tags=["debts"])


@router.post(
    "", response_model=DebtResponse, status_code=status.HTTP_201_CREATED,
    dependencies=[allow("debts:create")],
)
def create_debt(data: DebtCreate, current_user: CurrentUser, service: DebtSvc):
    return service.create(current_user.id, data)


@router.get("/paged", response_model=Page[DebtResponse], dependencies=[allow("debts:view")])
def page_debts(
    current_user: CurrentUser,
    service: DebtSvc,
    paging: Paging,
    status: DebtStatus | None = None,
    debtor_id: UUID | None = None,
):
    """Latest first unless `sort_by` is given: debtor, date, description, amount or status."""
    return service.page(current_user.id, paging, status=status, debtor_id=debtor_id)


@router.get("/{debt_id}", response_model=DebtResponse, dependencies=[allow("debts:view")])
def read_debt(debt_id: UUID, current_user: CurrentUser, service: DebtSvc):
    return service.get(debt_id, current_user.id)


@router.patch("/{debt_id}", response_model=DebtResponse, dependencies=[allow("debts:edit")])
def update_debt(debt_id: UUID, data: DebtUpdate, current_user: CurrentUser, service: DebtSvc):
    return service.update(debt_id, current_user.id, data)


@router.delete(
    "/{debt_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[allow("debts:delete")]
)
def delete_debt(debt_id: UUID, current_user: CurrentUser, service: DebtSvc):
    service.delete(debt_id, current_user.id)
