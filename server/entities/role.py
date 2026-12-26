from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from entities.base_entity import BaseEntity
from entities.validation.active_record import active_unique_index

# Built-in roles. Admin opens the Roles and Accounts pages; User is what everyone else is.
ADMIN_ROLE = "Admin"
USER_ROLE = "User"


class Role(BaseEntity):
    __tablename__ = "roles"

    name: Mapped[str] = mapped_column(String(50), nullable=False)  # unique while active
    description: Mapped[str] = mapped_column(String(255), nullable=False)


active_unique_index("uq_roles_active_name", Role.name)
