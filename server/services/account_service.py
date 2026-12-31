from uuid import UUID
from typing import Sequence

from entities.user import User
from repositories import PasswordResetTokenRepository, RefreshTokenRepository, UserRepository
from schemas.access import AccountCreate, AccountResponse, AccountUpdate
from schemas.pagination import Page, PageParams
from security import hash_password
from services.exceptions import BusinessRuleError, NotFoundError
from services.pagination import PaginationService
from services.role_service import RoleService


class AccountService:
    """Every user account, for administrators."""

    def __init__(
        self,
        users: UserRepository,
        tokens: RefreshTokenRepository,
        reset_tokens: PasswordResetTokenRepository,
        roles: RoleService,
    ):
        self.users = users
        self.tokens = tokens
        self.reset_tokens = reset_tokens
        self.roles = roles

    def _response(self, user: User) -> AccountResponse:
        return self._account(user, self.roles.role_of(user.id))

    def _responses(self, users: Sequence[User]) -> list[AccountResponse]:
        roles = self.roles.roles_of([u.id for u in users])  # once for the page, not per row
        return [self._account(u, roles[u.id]) for u in users]

    @staticmethod
    def _account(user: User, role: str | None) -> AccountResponse:
        return AccountResponse(
            id=user.id,
            first_name=user.first_name,
            last_name=user.last_name,
            email=user.email,
            role=role,
            date_created=user.date_created,
            is_active=user.is_active,
        )

    def page(self, params: PageParams) -> Page[AccountResponse]:
        return PaginationService(self.users).page(params, self._responses)

    def _active(self, account_id: UUID) -> User:
        account = self.users.get(account_id)
        if account is None or not account.is_active:
            raise NotFoundError("Account not found")
        return account

    def _check_email_is_free(self, email: str) -> None:
        other = self.users.get_by_email(email)
        if other is not None:
            deleted = "" if other.is_active else " It was deleted: restore it instead."
            raise BusinessRuleError(f"That email already has an account.{deleted}", field="email")

    def create(self, data: AccountCreate) -> AccountResponse:
        email = data.email.lower()
        role = self.roles.assignable(data.role_id)
        self._check_email_is_free(email)
        user = self.users.add(
            User(
                first_name=data.first_name,
                last_name=data.last_name,
                email=email,
                hashed_password=hash_password(data.password),
            )
        )
        self.roles.grant(user.id, role.name)
        return self._response(user)

    def update(self, account_id: UUID, data: AccountUpdate, actor: User) -> AccountResponse:
        """Change an account's details and assign its role."""
        account = self._active(account_id)
        values = data.model_dump(exclude_none=True)
        role_id = values.pop("role_id", None)
        role = self.roles.assignable(role_id) if role_id is not None else None
        if role is not None and account.id == actor.id and role.name != self.roles.role_of(actor.id):
            # Keeps the last administrator from locking everyone out.
            raise BusinessRuleError("You can't change your own role.", field="role_id")
        if "email" in values:
            values["email"] = values["email"].lower()
        email_changes = "email" in values and values["email"] != account.email
        if email_changes:
            self._check_email_is_free(values["email"])

        account = self.users.update(account, values)
        if email_changes:
            self.reset_tokens.mark_all_used_for_user(account.id)  # sent to the old address
        if role is not None:
            self.roles.grant(account.id, role.name)
        return self._response(account)

    def soft_delete(self, account_id: UUID, actor: User) -> None:
        """The account and its data are kept, but it can no longer sign in."""
        account = self._active(account_id)
        if account.id == actor.id:
            raise BusinessRuleError("You can't delete your own account here.")
        self.users.update(account, {"is_active": False})
        self.tokens.revoke_all_for_user(account.id)
        self.reset_tokens.mark_all_used_for_user(account.id)  # must not work after a restore

    def restore(self, account_id: UUID) -> None:
        account = self.users.get(account_id)
        if account is None or account.is_active:
            raise NotFoundError("Deleted account not found")
        self.users.update(account, {"is_active": True})
