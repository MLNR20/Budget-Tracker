from entities.user import User
from repositories.base import BaseRepository


class UserRepository(BaseRepository[User]):
    model = User
    sortable = {"name": User.first_name, "email": User.email, "date": User.date_created}
    searchable = (User.first_name, User.last_name, User.email)

    def get_by_email(self, email: str) -> User | None:
        return self.first(email=email.lower())

    def get_by_google_uid(self, uid: str) -> User | None:
        return self.first(google_uid=uid)
