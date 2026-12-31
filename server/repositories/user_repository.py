from uuid import UUID
from entities.user_role import UserRole
from entities.role import Role
from typing import Iterable, Sequence

from sqlalchemy import func, select

from entities.user import User
from repositories.base import BaseRepository


class UserRepository(BaseRepository[User]):
    model = User
    sortable = {
        "name": User.first_name,
        "email": User.email,
        "date": User.date_created,
        "status": User.is_active,
        # An account with no assigned role has the User role.
        "role": func.coalesce(
            select(Role.name)
            .join(UserRole, UserRole.role_id == Role.id)
            .where(UserRole.user_id == User.id, UserRole.is_active)
            .scalar_subquery(),
            "User",
        ),
    }
    searchable = (User.first_name, User.last_name, User.email)

    def get_by_email(self, email: str) -> User | None:
        return self.first(email=email.lower())

    def get_by_google_uid(self, uid: str) -> User | None:
        return self.first(google_uid=uid)

    def get_many(self, ids: Iterable[UUID]) -> Sequence[User]:
        """The users with these ids, by name."""
        stmt = select(User).where(User.id.in_(list(ids))).order_by(User.first_name, User.last_name)
        return self.session.scalars(stmt).all()
