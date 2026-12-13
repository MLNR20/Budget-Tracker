from entities.role import ADMIN_ROLE, USER_ROLE, Role
from entities.user_role import UserRole
from repositories import RoleRepository, UserRoleRepository
from schemas.access import RoleCreate, RoleOption, RoleResponse, RoleUpdate
from schemas.pagination import Page, PageParams
from services.exceptions import BusinessRuleError, NotFoundError
from services.pagination import paginate

_BUILT_IN = {
    ADMIN_ROLE: "Manages users, roles and pages, and can use every page.",
    USER_ROLE: "Manages their own budgets and transactions.",
}


class RoleService:
    def __init__(self, roles: RoleRepository, assignments: UserRoleRepository):
        self.roles = roles
        self.assignments = assignments

    def ensure_built_in_roles(self) -> None:
        """Create any missing built-in role. A deleted one stays deleted."""
        for name, description in _BUILT_IN.items():
            if self.roles.first(name=name) is None:
                self.roles.add(Role(name=name, description=description))

    def grant(self, user_id: int, role_name: str) -> None:
        role = self.roles.first(name=role_name, is_active=True)
        if role is None:
            raise NotFoundError("Role not found")
        assignment = self.assignments.first(user_id=user_id)
        if assignment is None:
            self.assignments.add(UserRole(user_id=user_id, role_id=role.id))
        else:
            self.assignments.update(assignment, {"role_id": role.id, "is_active": True})

    def role_of(self, user_id: int) -> str | None:
        """The account's role name, or None if that role has been deleted."""
        assignment = self.assignments.first(user_id=user_id, is_active=True)
        role = (
            self.roles.get(assignment.role_id)
            if assignment
            else self.roles.first(name=USER_ROLE)
        )
        return role.name if role is not None and role.is_active else None

    def is_admin(self, user_id: int) -> bool:
        return self.role_of(user_id) == ADMIN_ROLE

    def page(self, params: PageParams) -> Page[RoleResponse]:
        return paginate(
            self.roles, params, lambda rows: [RoleResponse.model_validate(r) for r in rows]
        )

    def options(self) -> list[RoleOption]:
        """The roles that can be assigned."""
        rows = self.roles.list(limit=1000, order_by=(Role.name,), is_active=True)
        return [RoleOption.model_validate(r) for r in rows]

    def assignable(self, role_id: int) -> Role:
        role = self.roles.get(role_id)
        if role is None or not role.is_active:
            raise BusinessRuleError("Choose a role that exists.")
        return role

    def _active(self, role_id: int) -> Role:
        role = self.roles.get(role_id)
        if role is None or not role.is_active:
            raise NotFoundError("Role not found")
        return role

    def _check_name_is_free(self, name: str, role_id: int | None = None) -> None:
        # Ignoring case: "admin" beside "Admin" would only confuse.
        for other in self.roles.list(limit=1000):
            if other.id != role_id and other.name.lower() == name.lower():
                deleted = "" if other.is_active else " It was deleted: restore it instead."
                raise BusinessRuleError(f'There is already a role called "{other.name}".{deleted}')

    def create(self, data: RoleCreate) -> RoleResponse:
        self._check_name_is_free(data.name)
        role = self.roles.add(Role(name=data.name, description=data.description))
        return RoleResponse.model_validate(role)

    def update(self, role_id: int, data: RoleUpdate) -> RoleResponse:
        role = self._active(role_id)
        values = data.model_dump(exclude_none=True)
        if "name" in values and values["name"] != role.name:
            if role.name in _BUILT_IN:
                raise BusinessRuleError(f"The {role.name} role can't be renamed.")
            self._check_name_is_free(values["name"], role.id)
        return RoleResponse.model_validate(self.roles.update(role, values))

    def soft_delete(self, role_id: int) -> None:
        """Accounts holding the role keep it, and have no access until given another."""
        role = self._active(role_id)
        if role.name in _BUILT_IN:
            # Without Admin nobody could manage anything; without User new accounts could do nothing.
            raise BusinessRuleError(f"The {role.name} role can't be deleted.")
        self.roles.update(role, {"is_active": False})

    def restore(self, role_id: int) -> None:
        role = self.roles.get(role_id)
        if role is None or role.is_active:
            raise NotFoundError("Deleted role not found")
        self.roles.update(role, {"is_active": True})
