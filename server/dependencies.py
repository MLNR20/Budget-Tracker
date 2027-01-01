import ipaddress
import logging
from functools import cache
from datetime import date
from typing import Annotated

from fastapi import Depends, HTTPException, Query, Request, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from config import CLIENT_IP_HEADER
from database import get_db
from entities.user import User
from repositories.audit_log_repository import AuditLogRepository
from repositories.bank_repository import BankRepository
from repositories.budget_limit_repository import BudgetLimitRepository
from repositories.budget_repository import BudgetRepository
from repositories.card_repository import CardRepository
from repositories.category_repository import CategoryRepository
from repositories.debt_repository import DebtRepository
from repositories.debtor_repository import DebtorRepository
from repositories.password_reset_token_repository import PasswordResetTokenRepository
from repositories import GoalBudgetRepository, GoalExpenseRepository, GoalRepository
from repositories.recurring_transaction_repository import RecurringTransactionRepository
from repositories import (
    PageRepository,
    PageVisitRepository,
    RolePagePermissionRepository,
    RoleRepository,
    UserRoleRepository,
)
from repositories.refresh_token_repository import RefreshTokenRepository
from repositories.transaction_repository import TransactionRepository
from repositories.user_repository import UserRepository
from schemas.pagination import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PageParams, SortDirection
from security import decode_access_token
from services.budget_limit_service import BudgetLimitService
from services.category_service import CategoryService
from services.debt_service import DebtService
from services.debtor_service import DebtorService
from services.funds_service import FundsService
from services import (
    AccountService,
    AdminExpenseService,
    AnalyticsService,
    AuditLogService,
    AuthService,
    BankService,
    BudgetService,
    CardService,
    ExpenseReportService,
    GoalService,
    PasswordResetService,
    PermissionService,
    RecurringTransactionService,
    RoleService,
    TransactionService,
)

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="auth/login")

DbSession = Annotated[Session, Depends(get_db)]


@cache
def _warn_header_missing() -> None:  # cached, so it is logged once
    logging.getLogger("uvicorn.error").warning(
        "%s is missing from a request; rate limiting by X-Forwarded-For instead.", CLIENT_IP_HEADER
    )


def get_client_ip(request: Request) -> str:
    """The visitor's address, for rate limiting.

    `request.client` isn't used first: behind a proxy uvicorn fills it from the FIRST
    X-Forwarded-For entry, which is whatever the visitor chose to send. The LAST entry is the one
    the nearest proxy added.
    """
    preferred = request.headers.get(CLIENT_IP_HEADER) if CLIENT_IP_HEADER else None
    if CLIENT_IP_HEADER and not preferred:
        _warn_header_missing()
    forwarded = ",".join(request.headers.getlist("x-forwarded-for")).rsplit(",", 1)[-1]
    peer = request.client.host if request.client else None

    for value in (preferred, forwarded, peer):
        try:
            address = ipaddress.ip_address((value or "").strip())
        except ValueError:
            continue
        # One IPv6 subscriber usually holds a whole /64, so count the block, not the address.
        if address.version == 6:
            return str(ipaddress.ip_network((address, 64), strict=False))
        return str(address)
    return "unknown"


ClientIp = Annotated[str, Depends(get_client_ip)]


def get_page_params(
    page: int = Query(1, ge=1, le=1_000_000),
    page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    search: str | None = Query(None, max_length=100),
    sort_by: str | None = Query(None, max_length=30),
    sort_dir: SortDirection | None = None,
    date_from: date | None = Query(None),
    tz_offset_minutes: int = Query(0, ge=-840, le=840, description="Minutes east of UTC"),
) -> PageParams:
    """The query string shared by every `/paged` endpoint."""
    return PageParams(
        page=page, page_size=page_size, search=search, sort_by=sort_by, sort_dir=sort_dir,
        date_from=date_from, tz_offset_minutes=tz_offset_minutes,
    )


Paging = Annotated[PageParams, Depends(get_page_params)]


def get_user_repository(db: DbSession) -> UserRepository:
    return UserRepository(db)


def get_budget_repository(db: DbSession) -> BudgetRepository:
    return BudgetRepository(db)


def get_card_repository(db: DbSession) -> CardRepository:
    return CardRepository(db)


UserRepo = Annotated[UserRepository, Depends(get_user_repository)]
BudgetRepo = Annotated[BudgetRepository, Depends(get_budget_repository)]
CardRepo = Annotated[CardRepository, Depends(get_card_repository)]


def get_refresh_token_repository(db: DbSession) -> RefreshTokenRepository:
    return RefreshTokenRepository(db)


RefreshTokenRepo = Annotated[RefreshTokenRepository, Depends(get_refresh_token_repository)]


def get_password_reset_token_repository(db: DbSession) -> PasswordResetTokenRepository:
    return PasswordResetTokenRepository(db)


PasswordResetTokenRepo = Annotated[
    PasswordResetTokenRepository, Depends(get_password_reset_token_repository)
]


def get_auth_service(
    users: UserRepo, tokens: RefreshTokenRepo, reset_tokens: PasswordResetTokenRepo
) -> AuthService:
    return AuthService(users, tokens, reset_tokens)


AuthSvc = Annotated[AuthService, Depends(get_auth_service)]


def get_password_reset_service(
    users: UserRepo, tokens: RefreshTokenRepo, reset_tokens: PasswordResetTokenRepo
) -> PasswordResetService:
    return PasswordResetService(users, tokens, reset_tokens)


PasswordResetSvc = Annotated[PasswordResetService, Depends(get_password_reset_service)]


def get_transaction_repository(db: DbSession) -> TransactionRepository:
    return TransactionRepository(db)


TransactionRepo = Annotated[TransactionRepository, Depends(get_transaction_repository)]


def get_category_service(db: DbSession) -> CategoryService:
    return CategoryService(CategoryRepository(db))


CategorySvc = Annotated[CategoryService, Depends(get_category_service)]


def get_budget_limit_service(db: DbSession, categories: CategorySvc) -> BudgetLimitService:
    return BudgetLimitService(BudgetLimitRepository(db), BudgetRepository(db), categories)


BudgetLimitSvc = Annotated[BudgetLimitService, Depends(get_budget_limit_service)]


def get_transaction_service(
    db: DbSession, transactions: TransactionRepo, categories: CategorySvc, limits: BudgetLimitSvc
) -> TransactionService:
    funds = FundsService(CardRepository(db), BankRepository(db))
    return TransactionService(transactions, categories, limits, funds)


TransactionSvc = Annotated[TransactionService, Depends(get_transaction_service)]


def get_goal_service(db: DbSession, budgets: BudgetRepo) -> GoalService:
    return GoalService(
        GoalRepository(db), GoalBudgetRepository(db), GoalExpenseRepository(db), budgets
    )


GoalSvc = Annotated[GoalService, Depends(get_goal_service)]


def get_recurring_repository(db: DbSession) -> RecurringTransactionRepository:
    return RecurringTransactionRepository(db)


RecurringRepo = Annotated[RecurringTransactionRepository, Depends(get_recurring_repository)]


def get_recurring_service(recurring: RecurringRepo, categories: CategorySvc) -> RecurringTransactionService:
    return RecurringTransactionService(recurring, categories)


RecurringSvc = Annotated[RecurringTransactionService, Depends(get_recurring_service)]


def get_analytics_service(transactions: TransactionRepo) -> AnalyticsService:
    return AnalyticsService(transactions)


AnalyticsSvc = Annotated[AnalyticsService, Depends(get_analytics_service)]


def get_expense_report_service(transactions: TransactionRepo) -> ExpenseReportService:
    return ExpenseReportService(transactions)


ExpenseReportSvc = Annotated[ExpenseReportService, Depends(get_expense_report_service)]


def get_budget_service(db: DbSession, budgets: BudgetRepo, cards: CardRepo) -> BudgetService:
    return BudgetService(budgets, cards, GoalBudgetRepository(db))


def get_card_service(db: DbSession, cards: CardRepo, budgets: BudgetRepo) -> CardService:
    return CardService(cards, budgets, BankRepository(db))


BudgetSvc = Annotated[BudgetService, Depends(get_budget_service)]
CardSvc = Annotated[CardService, Depends(get_card_service)]


def get_bank_service(db: DbSession) -> BankService:
    return BankService(BankRepository(db))


BankSvc = Annotated[BankService, Depends(get_bank_service)]


def get_debtor_service(db: DbSession) -> DebtorService:
    return DebtorService(DebtorRepository(db))


DebtorSvc = Annotated[DebtorService, Depends(get_debtor_service)]


def get_debt_service(db: DbSession) -> DebtService:
    return DebtService(DebtRepository(db), DebtorRepository(db))


DebtSvc = Annotated[DebtService, Depends(get_debt_service)]


def get_current_user(token: Annotated[str, Depends(oauth2_scheme)], users: UserRepo) -> User:
    credentials_error = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    user_id = decode_access_token(token)
    if user_id is None:
        raise credentials_error
    user = users.get(user_id)
    if user is None or not user.is_active:
        raise credentials_error
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def get_role_service(db: DbSession) -> RoleService:
    return RoleService(RoleRepository(db), UserRoleRepository(db))


RoleSvc = Annotated[RoleService, Depends(get_role_service)]


def get_account_service(
    users: UserRepo,
    tokens: RefreshTokenRepo,
    reset_tokens: PasswordResetTokenRepo,
    roles: RoleSvc,
) -> AccountService:
    return AccountService(users, tokens, reset_tokens, roles)


AccountSvc = Annotated[AccountService, Depends(get_account_service)]


def require_admin(current_user: CurrentUser, roles: RoleSvc) -> User:
    if not roles.is_admin(current_user.id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Administrators only")
    return current_user


AdminUser = Annotated[User, Depends(require_admin)]


def get_audit_log_service(db: DbSession) -> AuditLogService:
    return AuditLogService(AuditLogRepository(db), UserRepository(db))


AuditLogSvc = Annotated[AuditLogService, Depends(get_audit_log_service)]


def get_admin_expense_service(transactions: TransactionRepo, users: UserRepo) -> AdminExpenseService:
    return AdminExpenseService(transactions, users)


AdminExpenseSvc = Annotated[AdminExpenseService, Depends(get_admin_expense_service)]


def build_permission_service(db: Session) -> PermissionService:
    roles = RoleRepository(db)
    return PermissionService(
        PageRepository(db),
        RolePagePermissionRepository(db),
        PageVisitRepository(db),
        roles,
        RoleService(roles, UserRoleRepository(db)),
    )


def get_permission_service(db: DbSession) -> PermissionService:
    return build_permission_service(db)


PermissionSvc = Annotated[PermissionService, Depends(get_permission_service)]


def allow(*grants: str):
    """A route dependency: the user needs any one of `grants`, each written "page:action".

    A route used by more than one page names each of them.
    """

    def check(current_user: CurrentUser, permissions: PermissionSvc) -> None:
        if not permissions.allows(current_user.id, grants):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You don't have permission to do that.")

    return Depends(check)
