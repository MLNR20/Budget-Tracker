from uuid import UUID
from entities.debtor import Debtor
from repositories.debtor_repository import DebtorRepository
from schemas import DebtorCreate, DebtorResponse, DebtorUpdate, Page, PageParams
from services.exceptions import NotFoundError
from services.pagination import PaginationService


class DebtorService:
    """The people who owe a user money."""

    def __init__(self, debtors: DebtorRepository):
        self.debtors = debtors

    def get(self, debtor_id: UUID, user_id: UUID) -> Debtor:
        debtor = self.debtors.get_for_user(debtor_id, user_id)
        if debtor is None:
            raise NotFoundError("Debtor not found")
        return debtor

    def page(self, user_id: UUID, params: PageParams) -> Page[DebtorResponse]:
        return PaginationService(self.debtors, DebtorResponse).page(params, user_id=user_id)

    def options(self, user_id: UUID):
        """Every debtor by name, for dropdowns."""
        return self.debtors.list(
            limit=5000, order_by=(Debtor.first_name.asc(), Debtor.last_name.asc()), user_id=user_id
        )

    def create(self, user_id: UUID, data: DebtorCreate) -> Debtor:
        return self.debtors.add(Debtor(user_id=user_id, **data.model_dump()))

    def update(self, debtor_id: UUID, user_id: UUID, data: DebtorUpdate) -> Debtor:
        debtor = self.get(debtor_id, user_id)
        values = data.model_dump(exclude_unset=True)
        # A null name means "leave as it is"; a null anywhere else clears the field.
        names = {"first_name", "last_name"}
        values = {k: v for k, v in values.items() if v is not None or k not in names}
        return self.debtors.update(debtor, values)

    def delete(self, debtor_id: UUID, user_id: UUID) -> None:
        self.debtors.delete(self.get(debtor_id, user_id))
