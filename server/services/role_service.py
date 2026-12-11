from entities.role import ADMIN_ROLE, USER_ROLE, Role
from entities.user_role import UserRole
from repositories import RoleRepository, UserRoleRepository
from schemas.access import RoleResponse
from schemas.pagination import Page, PageParams
from services.exceptions import BusinessRuleError, NotFoundError
from services.pagination import paginate

_BUILT_IN = {
    ADMIN_ROLE: "Can see and delete roles and accounts.",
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

    def soft_delete(self, role_id: int) -> None:
        role = self.roles.get(role_id)
        if role is None or not role.is_active:
            raise NotFoundError("Role not found")
        if role.name == ADMIN_ROLE:
            # Nobody could open these pages again.
            raise BusinessRuleError("The Admin role can't be deleted.")
        self.roles.update(role, {"is_active": False})
