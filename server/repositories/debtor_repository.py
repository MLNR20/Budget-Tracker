from uuid import UUID
from entities.debtor import Debtor
from repositories.base import BaseRepository


class DebtorRepository(BaseRepository[Debtor]):
    model = Debtor
    sortable = {
        "first_name": Debtor.first_name,
        "last_name": Debtor.last_name,
        "contact_no": Debtor.contact_no,
        "email": Debtor.email,
        "relative": Debtor.relative,
        "payment_method": Debtor.payment_method,
        "date": Debtor.date_created,
        "updated": Debtor.date_updated,
    }
    searchable = (
        Debtor.first_name, Debtor.last_name, Debtor.contact_no, Debtor.email, Debtor.relative,
    )

    def get_for_user(self, debtor_id: UUID, user_id: UUID) -> Debtor | None:
        return self.first(id=debtor_id, user_id=user_id)
