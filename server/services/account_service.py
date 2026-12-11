from entities.user import User
from repositories import RefreshTokenRepository, UserRepository
from schemas.access import AccountResponse
from schemas.pagination import Page, PageParams
from services.exceptions import BusinessRuleError, NotFoundError
from services.pagination import paginate
from services.role_service import RoleService


class AccountService:
    """Every user account, for administrators."""

    def __init__(
        self, users: UserRepository, tokens: RefreshTokenRepository, roles: RoleService
    ):
        self.users = users
        self.tokens = tokens
        self.roles = roles

    def page(self, params: PageParams) -> Page[AccountResponse]:
        def with_role(rows):
            return [
                AccountResponse(
                    id=user.id,
                    first_name=user.first_name,
                    last_name=user.last_name,
                    email=user.email,
                    role=self.roles.role_of(user.id),
                    date_created=user.date_created,
                    is_active=user.is_active,
                )
                for user in rows
            ]

        return paginate(self.users, params, with_role)

    def soft_delete(self, account_id: int, actor: User) -> None:
        """The account and its data are kept, but it can no longer sign in."""
        account = self.users.get(account_id)
        if account is None or not account.is_active:
            raise NotFoundError("Account not found")
        if account.id == actor.id:
            raise BusinessRuleError("You can't delete your own account here.")
        self.users.update(account, {"is_active": False})
        self.tokens.revoke_all_for_user(account.id)
