from uuid import UUID
from sqlalchemy import select

from entities.user_role import UserRole
from repositories.base import BaseRepository


class UserRoleRepository(BaseRepository[UserRole]):
    model = UserRole

    def role_ids(self, user_ids: list[UUID]) -> dict[UUID, UUID]:
        """`{user_id: role_id}` for those of these accounts that were given a role."""
        stmt = select(UserRole.user_id, UserRole.role_id).where(
            UserRole.user_id.in_(user_ids), UserRole.is_active
        )
        return dict(self.session.execute(stmt).all())
