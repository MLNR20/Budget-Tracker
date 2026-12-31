from uuid import UUID
from typing import Sequence

from entities.bank import Bank
from repositories import BankRepository
from schemas import BankCreate, BankResponse, BankUpdate, Page, PageParams
from services.exceptions import BusinessRuleError, NotFoundError
from services.pagination import PaginationService


class BankService:
    """The banks a user keeps money in. A user can't have two banks with the same name."""

    def __init__(self, banks: BankRepository):
        self.banks = banks

    def get(self, bank_id: UUID, user_id: UUID) -> Bank:
        bank = self.banks.get_for_user(bank_id, user_id)
        if bank is None:
            raise NotFoundError("Bank not found")
        return bank

    def list(self, user_id: UUID, skip: int = 0, limit: int = 100) -> Sequence[Bank]:
        return self.banks.list(
            skip=skip, limit=limit, order_by=(Bank.name.asc(), Bank.id.asc()), user_id=user_id
        )

    def page(self, user_id: UUID, params: PageParams) -> Page[BankResponse]:
        return PaginationService(self.banks, BankResponse).page(params, user_id=user_id)

    def create(self, user_id: UUID, data: BankCreate) -> Bank:
        self._ensure_name_free(user_id, data.name)
        return self.banks.add(Bank(user_id=user_id, **data.model_dump()))

    def update(self, bank_id: UUID, user_id: UUID, data: BankUpdate) -> Bank:
        bank = self.get(bank_id, user_id)
        values = data.model_dump(exclude_unset=True, exclude_none=True)
        if "name" in values:
            self._ensure_name_free(user_id, values["name"], exclude_bank_id=bank.id)
        return self.banks.update(bank, values)

    def delete(self, bank_id: UUID, user_id: UUID) -> None:
        self.banks.delete(self.get(bank_id, user_id))

    def _ensure_name_free(
        self, user_id: UUID, name: str, exclude_bank_id: UUID | None = None
    ) -> None:
        if self.banks.name_taken(user_id, name, exclude_bank_id):
            raise BusinessRuleError(f'You already have a bank named "{name}"', field="name")
