from uuid import UUID
from entities.role import ADMIN_ROLE, USER_ROLE, Role
from entities.user_role import UserRole
from entities.validation import ActiveRecordValidator
from repositories import RoleRepository, UserRoleRepository
from schemas.access import RoleCreate, RoleOption, RoleResponse, RoleUpdate
from schemas.pagination import Page, PageParams
from services.exceptions import BusinessRuleError, NotFoundError
from services.pagination import PaginationService

_BUILT_IN = {
    ADMIN_ROLE: "Manages users, roles and pages, and can use every page.",
    USER_ROLE: "Manages their own budgets and transactions.",
}


class RoleService:
    def __init__(self, roles: RoleRepository, assignments: UserRoleRepository):
        self.roles = roles
        self.assignments = assignments
        self.names = ActiveRecordValidator(roles.session, Role)

    def ensure_built_in_roles(self) -> None:
        """Create any missing built-in role. A deleted one stays deleted."""
        for name, description in _BUILT_IN.items():
            if self.roles.first(name=name) is None:
                self.roles.add(Role(name=name, description=description))

    def grant(self, user_id: UUID, role_name: str) -> None:
        role = self.roles.first(name=role_name, is_active=True)
        if role is None:
            raise NotFoundError("Role not found")
        assignment = self.assignments.first(user_id=user_id)
        if assignment is None:
            self.assignments.add(UserRole(user_id=user_id, role_id=role.id))
        else:
            self.assignments.update(assignment, {"role_id": role.id, "is_active": True})

    def role_of(self, user_id: UUID) -> str | None:
        """The account's role name, or None if that role has been deleted."""
        assignment = self.assignments.first(user_id=user_id, is_active=True)
        role = (
            self.roles.get(assignment.role_id)
            if assignment
            else self.roles.first(name=USER_ROLE)
        )
        return role.name if role is not None and role.is_active else None

    def roles_of(self, user_ids: list[UUID]) -> dict[UUID, str | None]:
        """`role_of` for many accounts, in three queries however many there are."""
        assigned = self.assignments.role_ids(user_ids)
        roles = {r.id: r for r in self.roles.get_many(set(assigned.values()))}
        default = self.roles.first(name=USER_ROLE)

        def name(role: Role | None) -> str | None:
            return role.name if role is not None and role.is_active else None

        return {
            user_id: name(roles.get(assigned[user_id]) if user_id in assigned else default)
            for user_id in user_ids
        }

    def is_admin(self, user_id: UUID) -> bool:
        return self.role_of(user_id) == ADMIN_ROLE

    def page(self, params: PageParams) -> Page[RoleResponse]:
        return PaginationService(self.roles, RoleResponse).page(params)

    def options(self) -> list[RoleOption]:
        """The roles that can be assigned."""
        rows = self.roles.list(limit=1000, order_by=(Role.name,), is_active=True)
        return [RoleOption.model_validate(r) for r in rows]

    def assignable(self, role_id: UUID) -> Role:
        role = self.roles.get(role_id)
        if role is None or not role.is_active:
            raise BusinessRuleError("Choose a role that exists.", field="role_id")
        return role

    def _active(self, role_id: UUID) -> Role:
        role = self.roles.get(role_id)
        if role is None or not role.is_active:
            raise NotFoundError("Role not found")
        return role

    def create(self, data: RoleCreate) -> RoleResponse:
        role = self.names.save(
            data.name,
            lambda: self.roles.add(Role(name=data.name, description=data.description)),
        )
        return RoleResponse.model_validate(role)

    def update(self, role_id: UUID, data: RoleUpdate) -> RoleResponse:
        role = self._active(role_id)
        values = data.model_dump(exclude_none=True)
        if "name" in values and values["name"] != role.name:
            if role.name in _BUILT_IN:
                raise BusinessRuleError(f"The {role.name} role can't be renamed.", field="name")
            role = self.names.save(
                values["name"], lambda: self.roles.update(role, values), exclude_id=role.id
            )
        else:
            role = self.roles.update(role, values)
        return RoleResponse.model_validate(role)

    def soft_delete(self, role_id: UUID) -> None:
        """Accounts holding the role keep it, and have no access until given another."""
        role = self._active(role_id)
        if role.name in _BUILT_IN:
            # Without Admin nobody could manage anything; without User new accounts could do nothing.
            raise BusinessRuleError(f"The {role.name} role can't be deleted.")
        self.roles.update(role, {"is_active": False})

    def restore(self, role_id: UUID) -> None:
        role = self.roles.get(role_id)
        if role is None or role.is_active:
            raise NotFoundError("Deleted role not found")
        # A new role may have taken the name since this one was deleted.
        self.names.save(
            role.name, lambda: self.roles.update(role, {"is_active": True}), exclude_id=role.id
        )
