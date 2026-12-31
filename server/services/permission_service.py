from uuid import UUID
from entities.page import Page
from entities.role import ADMIN_ROLE, USER_ROLE, Role
from entities.role_page_permission import RolePagePermission
from repositories import (
    PageRepository,
    PageVisitRepository,
    RolePagePermissionRepository,
    RoleRepository,
)
from schemas.access import Access, PageResponse, RolePermission
from schemas.pagination import Page as ResultPage
from schemas.pagination import PageParams
from services.exceptions import BusinessRuleError, NotFoundError
from services.page_registry import ACTIONS, PAGES, PAGES_BY_KEY, PageSpec
from services.pagination import PaginationService
from services.role_service import RoleService


def _granted(row: RolePagePermission, spec: PageSpec) -> list[str]:
    return [action for action in spec.actions if getattr(row, f"can_{action}")]


def _columns(actions: set[str]) -> dict[str, bool]:
    return {f"can_{action}": action in actions for action in ACTIONS}


class PermissionService:
    """The pages, and what each role may do on them."""

    def __init__(
        self,
        pages: PageRepository,
        permissions: RolePagePermissionRepository,
        visits: PageVisitRepository,
        role_repository: RoleRepository,
        roles: RoleService,
    ):
        self.pages = pages
        self.permissions = permissions
        self.visits = visits
        self.role_repository = role_repository
        self.roles = roles

    def sync_pages(self) -> None:
        """Add pages that are in the registry but not yet in the database, and give the User role
        full use of them. Existing rows keep what an administrator did to them."""
        everyone = self.role_repository.first(name=USER_ROLE)
        for spec in PAGES:
            page = self.pages.first(key=spec.key)
            if page is not None:
                if page.name != spec.name:
                    self.pages.update(page, {"name": spec.name})
                continue
            page = self.pages.add(Page(key=spec.key, name=spec.name))
            if everyone is not None and not spec.locked:
                self.permissions.add(
                    RolePagePermission(
                        role_id=everyone.id, page_id=page.id, **_columns(set(spec.actions))
                    )
                )

    # ---- what one user may do ----

    def access_for(self, user_id: UUID) -> Access:
        role = self.roles.role_of(user_id)
        return Access(
            is_admin=role == ADMIN_ROLE, role=role, permissions=self._permissions_of(role)
        )

    def _permissions_of(self, role_name: str | None) -> dict[str, list[str]]:
        active = {p.key: p for p in self.pages.list(limit=1000, is_active=True)}
        role = self.role_repository.first(name=role_name, is_active=True) if role_name else None
        rows = (
            {row.page_id: row for row in self.permissions.list(limit=1000, role_id=role.id)}
            if role
            else {}
        )
        result = {}
        for spec in PAGES:
            page = active.get(spec.key)
            if page is None:
                continue
            if spec.core or role_name == ADMIN_ROLE:
                granted = list(spec.actions)
            elif spec.admin_only or page.id not in rows:
                granted = []
            else:
                granted = _granted(rows[page.id], spec)
            # Without "view" the other actions can't be reached.
            if "view" in granted:
                result[spec.key] = granted
        return result

    def allows(self, user_id: UUID, grants: tuple[str, ...]) -> bool:
        """Whether the user holds any of `grants`, each written "page:action"."""
        permissions = self.access_for(user_id).permissions
        return any(
            action in permissions.get(key, ())
            for key, _, action in (grant.partition(":") for grant in grants)
        )

    # ---- what an administrator changes ----

    def _editable_role(self, role_id: UUID) -> Role:
        role = self.role_repository.get(role_id)
        if role is None or not role.is_active:
            raise NotFoundError("Role not found")
        if role.name == ADMIN_ROLE:
            raise BusinessRuleError("The Admin role always has every permission.")
        return role

    def role_permissions(self, role_id: UUID) -> list[RolePermission]:
        role = self._editable_role(role_id)
        rows = {r.page_id: r for r in self.permissions.list(limit=1000, role_id=role.id)}
        result = []
        for spec in PAGES:
            page = self.pages.first(key=spec.key)
            if page is None or spec.locked:
                continue
            row = rows.get(page.id)
            result.append(
                RolePermission(
                    page=spec.key,
                    name=spec.name,
                    actions=list(spec.actions),
                    granted=_granted(row, spec) if row else [],
                    page_active=page.is_active,
                )
            )
        return result

    def set_role_permissions(self, role_id: UUID, grants: dict[str, list[str]]) -> None:
        """Replace what a role may do on the pages named in `grants`."""
        role = self._editable_role(role_id)
        changes = []  # all checked before any is saved
        for key, actions in grants.items():
            spec = PAGES_BY_KEY.get(key)
            page = self.pages.first(key=key) if spec and not spec.locked else None
            if page is None:
                raise BusinessRuleError(f"Permissions can't be set for '{key}'.")
            unknown = set(actions) - set(spec.actions)
            if unknown:
                raise BusinessRuleError(f"{spec.name} has no '{sorted(unknown)[0]}' permission.")
            # Any other action is useless without being able to open the page.
            changes.append((page, _columns(set(actions) | ({"view"} if actions else set()))))

        for page, values in changes:
            row = self.permissions.first(role_id=role.id, page_id=page.id)
            if row is None:
                self.permissions.add(
                    RolePagePermission(role_id=role.id, page_id=page.id, **values)
                )
            else:
                self.permissions.update(row, values)

    # ---- the pages themselves ----

    def page(self, params: PageParams) -> ResultPage[PageResponse]:
        def with_stats(rows):
            stats = self.visits.stats([row.id for row in rows])
            result = []
            for row in rows:
                spec = PAGES_BY_KEY.get(row.key)
                count, last = stats.get(row.id, (0, None))
                result.append(
                    PageResponse(
                        id=row.id,
                        key=row.key,
                        name=row.name,
                        locked=spec is None or spec.locked,
                        is_active=row.is_active,
                        visits=count,
                        last_opened=last,
                    )
                )
            return result

        return PaginationService(self.pages).page(params, with_stats)

    def soft_delete_page(self, page_id: UUID) -> None:
        page = self.pages.get(page_id)
        if page is None or not page.is_active:
            raise NotFoundError("Page not found")
        spec = PAGES_BY_KEY.get(page.key)
        if spec is None or spec.locked:
            raise BusinessRuleError(f"The {page.name} page can't be deleted.")
        self.pages.update(page, {"is_active": False})

    def restore_page(self, page_id: UUID) -> None:
        page = self.pages.get(page_id)
        if page is None or page.is_active:
            raise NotFoundError("Deleted page not found")
        self.pages.update(page, {"is_active": True})
