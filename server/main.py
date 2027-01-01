import mimetypes
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from config import ADMIN_EMAILS, CORS_ORIGINS
from database import SessionLocal, init_db
from dependencies import build_permission_service
from listeners import AuditListener
from middleware import AuditMiddleware
from routers import (
    accounts,
    analytics,
    audit_logs,
    auth,
    banks,
    budgets,
    cards,
    categories,
    debtors,
    debts,
    expenses,
    goals,
    pages,
    recurring,
    reports,
    roles,
    transactions,
    users,
)
from services import (
    AuthenticationError,
    BusinessRuleError,
    NotFoundError,
    RateLimitError,
)
from entities.validation import DuplicateActiveRecordError
from services.admin_bootstrap import grant_configured_admins


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    with SessionLocal() as db:
        permissions = build_permission_service(db)
        permissions.roles.ensure_built_in_roles()  # before the pages: User is granted them
        permissions.sync_pages()
        grant_configured_admins(db, ADMIN_EMAILS)
    yield


app = FastAPI(title="Budget Tracker API", lifespan=lifespan)

# Record every state-changing request. Added before CORS, so CORS stays the outermost layer.
app.add_middleware(AuditMiddleware, listener=AuditListener(SessionLocal))

# Allow a client served from elsewhere (such as the dev server) to call this API
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.exception_handler(AuthenticationError)
async def authentication_handler(_request: Request, exc: AuthenticationError):
    return JSONResponse(
        status_code=401,
        content={"detail": exc.message},
        headers={"WWW-Authenticate": "Bearer"},
    )


@app.exception_handler(RateLimitError)
async def rate_limit_handler(_request: Request, exc: RateLimitError):
    return JSONResponse(
        status_code=429,
        content={"detail": exc.message},
        headers={"Retry-After": str(exc.retry_after)},
    )


def _service_error(status_code: int, exc: NotFoundError | BusinessRuleError) -> JSONResponse:
    content: dict = {"detail": exc.message}
    if exc.field:
        content["errors"] = {exc.field: exc.message}
    return JSONResponse(status_code=status_code, content=content)


@app.exception_handler(NotFoundError)
async def not_found_handler(_request: Request, exc: NotFoundError):
    return _service_error(404, exc)


@app.exception_handler(BusinessRuleError)
async def business_rule_handler(_request: Request, exc: BusinessRuleError):
    return _service_error(422, exc)


@app.exception_handler(DuplicateActiveRecordError)
async def duplicate_record_handler(_request: Request, exc: DuplicateActiveRecordError):
    return JSONResponse(
        status_code=422, content={"detail": exc.message, "errors": {exc.field: exc.message}}
    )


app.include_router(auth.router)
app.include_router(users.router)
app.include_router(budgets.router)
app.include_router(cards.router)
app.include_router(banks.router)
app.include_router(categories.router)
app.include_router(debtors.router)
app.include_router(debts.router)
app.include_router(transactions.router)
app.include_router(recurring.router)
app.include_router(goals.router)
app.include_router(analytics.router)
app.include_router(expenses.router)
app.include_router(reports.router)
app.include_router(roles.router)
app.include_router(accounts.router)
app.include_router(audit_logs.router)
app.include_router(pages.router)


@app.get("/health")
def health():
    return {"status": "ok"}


class ClientFiles(StaticFiles):
    """The client's files keep their names between releases, so browsers must ask every time.

    Without this they may reuse an old script after a deploy. An unchanged file still costs no
    download: the ETag gets an empty 304 back.
    """

    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = "no-cache"
        return response


# Browsers refuse to run a module served as anything else, and some Windows setups map .js wrongly.
mimetypes.add_type("text/javascript", ".js")

# Serve the client from the same origin as the API. Mounted last, so every API route wins over it.
_CLIENT_DIR = Path(__file__).resolve().parent.parent / "client"
if _CLIENT_DIR.is_dir():
    app.mount("/", ClientFiles(directory=_CLIENT_DIR, html=True), name="client")
