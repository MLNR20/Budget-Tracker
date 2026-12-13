from entities.role_page_permission import RolePagePermission
from repositories.base import BaseRepository


class RolePagePermissionRepository(BaseRepository[RolePagePermission]):
    model = RolePagePermission
