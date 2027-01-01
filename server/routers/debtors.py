from uuid import UUID
from fastapi import APIRouter, status

from dependencies import CurrentUser, DebtorSvc, Paging, allow
from schemas import DebtorCreate, DebtorOption, DebtorResponse, DebtorUpdate, Page

router = APIRouter(prefix="/debtors", tags=["debtors"])


@router.post(
    "", response_model=DebtorResponse, status_code=status.HTTP_201_CREATED,
    dependencies=[allow("debtors:create")],
)
def create_debtor(data: DebtorCreate, current_user: CurrentUser, service: DebtorSvc):
    return service.create(current_user.id, data)


@router.get("/paged", response_model=Page[DebtorResponse], dependencies=[allow("debtors:view")])
def page_debtors(current_user: CurrentUser, service: DebtorSvc, paging: Paging):
    """`sort_by`: first_name, last_name, contact_no, date or updated."""
    return service.page(current_user.id, paging)


@router.get(
    "/options", response_model=list[DebtorOption],
    dependencies=[allow("debtors:view", "debts:view")],
)
def debtor_options(current_user: CurrentUser, service: DebtorSvc):
    return service.options(current_user.id)


@router.get("/{debtor_id}", response_model=DebtorResponse, dependencies=[allow("debtors:view")])
def read_debtor(debtor_id: UUID, current_user: CurrentUser, service: DebtorSvc):
    return service.get(debtor_id, current_user.id)


@router.patch("/{debtor_id}", response_model=DebtorResponse, dependencies=[allow("debtors:edit")])
def update_debtor(
    debtor_id: UUID, data: DebtorUpdate, current_user: CurrentUser, service: DebtorSvc
):
    return service.update(debtor_id, current_user.id, data)


@router.delete(
    "/{debtor_id}", status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[allow("debtors:delete")],
)
def delete_debtor(debtor_id: UUID, current_user: CurrentUser, service: DebtorSvc):
    service.delete(debtor_id, current_user.id)
