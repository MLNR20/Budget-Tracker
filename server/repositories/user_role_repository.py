from entities.user_role import UserRole
from repositories.base import BaseRepository


class UserRoleRepository(BaseRepository[UserRole]):
    model = UserRole
