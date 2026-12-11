from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from entities.base_entity import BaseEntity

# Built-in roles. Admin opens the Roles and Accounts pages; User is what everyone else is.
ADMIN_ROLE = "Admin"
USER_ROLE = "User"


class Role(BaseEntity):
    __tablename__ = "roles"

    name: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    description: Mapped[str] = mapped_column(String(255), nullable=False)
