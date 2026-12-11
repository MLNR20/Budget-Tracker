from entities.role import Role
from repositories.base import BaseRepository


class RoleRepository(BaseRepository[Role]):
    model = Role
    sortable = {"name": Role.name, "date": Role.date_created}
    searchable = (Role.name, Role.description)
