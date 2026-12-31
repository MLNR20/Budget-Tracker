from uuid import UUID
from typing import Iterable, Sequence

from sqlalchemy import select

from entities.role import Role
from repositories.base import BaseRepository


class RoleRepository(BaseRepository[Role]):
    model = Role
    sortable = {
        "name": Role.name,
        "description": Role.description,
        "date": Role.date_created,
        "status": Role.is_active,
    }
    searchable = (Role.name, Role.description)

    def get_many(self, ids: Iterable[UUID]) -> Sequence[Role]:
        return self.session.scalars(select(Role).where(Role.id.in_(list(ids)))).all()
