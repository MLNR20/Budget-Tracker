import secrets
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Cookie, Depends, Request, Response, status
from fastapi.responses import JSONResponse
from fastapi.security import OAuth2PasswordRequestForm

from config import (
    COOKIE_SECURE,
    FIREBASE_CONFIG,
    PASSWORD_RESET_CODE,
    REFRESH_TOKEN_EXPIRE_DAYS,
    RESET_WITHOUT_EMAIL,
)
from database import SessionLocal
from dependencies import AuthSvc, ClientIp, PasswordResetSvc
from repositories import PasswordResetTokenRepository, RefreshTokenRepository, UserRepository
from schemas import (
    FirebaseConfig,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    GoogleSignInRequest,
    GoogleToken,
    Message,
    ResetOptions,
    ResetPasswordRequest,
    Token,
)
from security import decode_access_token
from services import (
    AuthenticationError,
    BusinessRuleError,
    NotFoundError,
    PasswordResetService,
    TokenPair,
)
from services.google_identity import verify_google_id_token
from services.rate_limiter import (
    FORGOT_BY_EMAIL,
    FORGOT_BY_IP,
    LOGIN_BY_EMAIL,
    LOGIN_BY_IP,
    REGISTER_BY_IP,
    RESET_BY_IP,
    limiter,
)

router = APIRouter(prefix="/auth", tags=["auth"])

REFRESH_COOKIE = "refresh_token"
# Only sent to /auth/* (refresh and logout), never with ordinary API calls.
_COOKIE = {"path": "/auth", "httponly": True, "secure": COOKIE_SECURE, "samesite": "lax"}


def _set_refresh_cookie(response: Response, raw_token: str) -> None:
    response.set_cookie(
        REFRESH_COOKIE, raw_token, max_age=REFRESH_TOKEN_EXPIRE_DAYS * 24 * 3600, **_COOKIE
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(REFRESH_COOKIE, **_COOKIE)


def _token_body(pair: TokenPair) -> Token:
    return Token(access_token=pair.access_token, expires_in=pair.expires_in)


@router.post("/login", response_model=Token)
def login(
    form: Annotated[OAuth2PasswordRequestForm, Depends()],
    response: Response,
    service: AuthSvc,
    ip: ClientIp,
    request: Request,
):
    """OAuth2 password flow: form fields `username` (the email) and `password`.

    Returns a short-lived access token in the body and sets the refresh token as an HttpOnly cookie.
    """
    email = form.username.strip().lower()[:254]
    limiter.acquire((LOGIN_BY_IP, ip), (LOGIN_BY_EMAIL, email))
    pair = service.login(form.username, form.password)  # a failure raises and stays counted
    limiter.release(LOGIN_BY_IP, ip)  # not cleared: one good password mustn't reset the address
    limiter.clear(LOGIN_BY_EMAIL, email)
    request.state.audit_user_id = decode_access_token(pair.access_token)
    _set_refresh_cookie(response, pair.refresh_token)
    return _token_body(pair)


@router.get("/firebase-config", response_model=FirebaseConfig)
def firebase_config():
    """What the browser needs to offer "Sign in with Google", if it is set up."""
    return FirebaseConfig(config=FIREBASE_CONFIG)


@router.post("/google", response_model=GoogleToken)
def google_sign_in(
    data: GoogleSignInRequest,
    response: Response,
    service: AuthSvc,
    ip: ClientIp,
    request: Request,
):
    """Sign in (or up) with the ID token Firebase gave the browser after a Google sign-in."""
    if not FIREBASE_CONFIG:
        raise NotFoundError("Google sign-in is not set up.")
    limiter.acquire((LOGIN_BY_IP, ip))  # a failure raises and stays counted
    identity = verify_google_id_token(data.id_token, FIREBASE_CONFIG["projectId"])
    pair, created = service.google_sign_in(
        identity, before_create=lambda: limiter.acquire((REGISTER_BY_IP, ip))
    )
    limiter.release(LOGIN_BY_IP, ip)
    request.state.audit_user_id = decode_access_token(pair.access_token)
    _set_refresh_cookie(response, pair.refresh_token)
    return GoogleToken(access_token=pair.access_token, expires_in=pair.expires_in, created=created)


@router.post("/refresh", response_model=Token)
def refresh(
    response: Response,
    service: AuthSvc,
    request: Request,
    refresh_token: Annotated[str | None, Cookie()] = None,
):
    """Trade the refresh cookie for a new access token. The refresh token is rotated every time."""
    try:
        if not refresh_token:
            raise AuthenticationError("Missing refresh token")
        pair = service.refresh(refresh_token)
    except AuthenticationError as exc:
        # A dead refresh token is useless to the browser: drop the cookie along with the 401.
        failure = JSONResponse(status_code=status.HTTP_401_UNAUTHORIZED, content={"detail": exc.message})
        _clear_refresh_cookie(failure)
        return failure
    request.state.audit_user_id = decode_access_token(pair.access_token)
    _set_refresh_cookie(response, pair.refresh_token)
    return _token_body(pair)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    response: Response,
    service: AuthSvc,
    request: Request,
    refresh_token: Annotated[str | None, Cookie()] = None,
):
    """Revoke this session's refresh token and clear the cookie. Safe to call when logged out."""
    request.state.audit_user_id = service.logout(refresh_token)
    _clear_refresh_cookie(response)


def _send_reset_email_in_background(email: str) -> None:
    # Runs after the response is sent, with its own database session (the request's is closed).
    with SessionLocal() as db:
        PasswordResetService(
            UserRepository(db), RefreshTokenRepository(db), PasswordResetTokenRepository(db)
        ).email_reset_link(email)


@router.get("/reset-options", response_model=ResetOptions)
def reset_options():
    """What the forgot-password form has to ask for."""
    return ResetOptions(code_required=bool(PASSWORD_RESET_CODE))


@router.post(
    "/forgot-password", response_model=ForgotPasswordResponse, response_model_exclude_none=True
)
def forgot_password(
    data: ForgotPasswordRequest,
    background: BackgroundTasks,
    service: PasswordResetSvc,
    ip: ClientIp,
):
    """Email a password-reset link.

    Unless a reset code is configured (see below), this answers the same thing whether or not the account exists, and does the real work after
    responding, so neither the reply nor its timing reveals which emails are registered.

    The exception is development without SMTP (`RESET_WITHOUT_EMAIL`): nothing is emailed, and
    the reply carries the token of an existing account so the client can go straight to the
    new-password screen.

    With `PASSWORD_RESET_CODE` set, nothing is emailed either: the token is handed back only to a
    request carrying that code.
    """
    # Counted whether or not the account exists, so a 429 says nothing about that either.
    limiter.acquire((FORGOT_BY_IP, ip), (FORGOT_BY_EMAIL, data.email.lower()))
    token = None
    detail = "If an account exists for that email, a reset link is on its way."
    if PASSWORD_RESET_CODE:
        # Checked before the account is looked up, so a wrong code learns nothing about emails.
        given = (data.reset_code or "").strip().encode()
        if not secrets.compare_digest(given, PASSWORD_RESET_CODE.encode()):
            raise BusinessRuleError("That reset code is incorrect.")
        token = service.token_for(data.email)
        if token is None:
            detail = "No account can be reset with that email."
    elif RESET_WITHOUT_EMAIL:
        token = service.token_for(data.email)
    else:
        background.add_task(_send_reset_email_in_background, data.email)
    return ForgotPasswordResponse(detail=detail, reset_token=token)


@router.post("/reset-password", response_model=Message)
def reset_password(
    data: ResetPasswordRequest, response: Response, service: PasswordResetSvc, ip: ClientIp
):
    """Set a new password using the token from the emailed link. Signs the user out everywhere."""
    limiter.acquire((RESET_BY_IP, ip))
    service.reset_password(data.token, data.new_password)
    _clear_refresh_cookie(response)
    return Message(detail="Password updated. You can now log in with your new password.")
