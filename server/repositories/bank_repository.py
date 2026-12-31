from uuid import UUID
from sqlalchemy import func, select

from entities.bank import Bank
from repositories.base import BaseRepository


class BankRepository(BaseRepository[Bank]):
    model = Bank
    sortable = {"name": Bank.name, "date": Bank.date_created, "balance": Bank.balance + Bank.net}
    searchable = (Bank.name,)

    def get_for_user(self, bank_id: UUID, user_id: UUID) -> Bank | None:
        return self.first(id=bank_id, user_id=user_id)

    def name_taken(self, user_id: UUID, name: str, exclude_bank_id: UUID | None = None) -> bool:
        """Whether the user already has a bank with this name (ignoring case)."""
        stmt = select(Bank.id).where(
            Bank.user_id == user_id, func.lower(Bank.name) == name.lower()
        )
        if exclude_bank_id is not None:
            stmt = stmt.where(Bank.id != exclude_bank_id)
        return self.session.scalars(stmt.limit(1)).first() is not None
