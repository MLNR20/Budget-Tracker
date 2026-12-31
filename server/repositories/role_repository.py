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
