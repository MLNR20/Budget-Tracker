from uuid import UUID
from fastapi import APIRouter, Query, status

from dependencies import BankSvc, CurrentUser, Paging, allow
from schemas import BankCreate, BankResponse, BankUpdate, Page

router = APIRouter(prefix="/banks", tags=["banks"])


@router.post(
    "", response_model=BankResponse, status_code=status.HTTP_201_CREATED,
    dependencies=[allow("banks:create")],
)
def create_bank(data: BankCreate, current_user: CurrentUser, service: BankSvc):
    return service.create(current_user.id, data)


@router.get("", response_model=list[BankResponse], dependencies=[allow("banks:view")])
def list_banks(
    current_user: CurrentUser,
    service: BankSvc,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
):
    return service.list(current_user.id, skip=skip, limit=limit)


@router.get("/paged", response_model=Page[BankResponse], dependencies=[allow("banks:view")])
def page_banks(current_user: CurrentUser, service: BankSvc, paging: Paging):
    """`sort_by`: name or date."""
    return service.page(current_user.id, paging)


@router.get("/{bank_id}", response_model=BankResponse, dependencies=[allow("banks:view")])
def read_bank(bank_id: UUID, current_user: CurrentUser, service: BankSvc):
    return service.get(bank_id, current_user.id)


@router.patch("/{bank_id}", response_model=BankResponse, dependencies=[allow("banks:edit")])
def update_bank(bank_id: UUID, data: BankUpdate, current_user: CurrentUser, service: BankSvc):
    return service.update(bank_id, current_user.id, data)


@router.delete(
    "/{bank_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[allow("banks:delete")]
)
def delete_bank(bank_id: UUID, current_user: CurrentUser, service: BankSvc):
    service.delete(bank_id, current_user.id)
