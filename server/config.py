import os
import secrets
from pathlib import Path

from dotenv import load_dotenv

# Loads server/.env into the environment (real environment variables take priority).
load_dotenv(Path(__file__).parent / ".env")

_DEFAULT_SQLITE = f"sqlite:///{Path(__file__).parent / 'budget_tracker.db'}"


def _bool(name: str, default: bool) -> bool:
    value = os.environ.get(name)
    return default if value is None else value.strip().lower() in ("1", "true", "yes", "on")


# APP_ENV=production refuses to start with development fallbacks (checked below).
PRODUCTION: bool = os.environ.get("APP_ENV", "development").strip().lower() == "production"

# The public address. Render sets RENDER_EXTERNAL_URL itself; FRONTEND_URL overrides it.
_PUBLIC_URL = os.environ.get("FRONTEND_URL") or os.environ.get("RENDER_EXTERNAL_URL")

if PRODUCTION:
    _missing = [n for n in ("DATABASE_URL", "SECRET_KEY") if not os.environ.get(n)]
    if not _PUBLIC_URL:
        _missing.append("FRONTEND_URL")
    if _missing:
        raise RuntimeError(f"APP_ENV=production needs these variables set: {', '.join(_missing)}")
    if len(os.environ["SECRET_KEY"]) < 32:
        raise RuntimeError("SECRET_KEY must be at least 32 characters in production")

DATABASE_URL: str = os.environ.get("DATABASE_URL") or _DEFAULT_SQLITE

# Without SECRET_KEY set, a random key is used and every access token is invalidated on restart.
SECRET_KEY: str = os.environ.get("SECRET_KEY") or secrets.token_urlsafe(32)

# Access tokens are short-lived JWTs; refresh tokens are long-lived, stored hashed in the database.
ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.environ.get("ACCESS_TOKEN_EXPIRE_MINUTES", "15"))
REFRESH_TOKEN_EXPIRE_DAYS: int = int(os.environ.get("REFRESH_TOKEN_EXPIRE_DAYS", "7"))

# Which calendar day "today" is, for recurring transactions (a rule due on the 1st should fire on
# the user's 1st, not the server's UTC 1st). IANA name, e.g. "Asia/Manila".
APP_TIMEZONE: str = os.environ.get("APP_TIMEZONE", "Asia/Manila")

# Password reset: single-use link, valid for this many minutes.
PASSWORD_RESET_EXPIRE_MINUTES: int = int(os.environ.get("PASSWORD_RESET_EXPIRE_MINUTES", "30"))
# Where the front end lives; reset links point here.
FRONTEND_URL: str = (_PUBLIC_URL or "http://localhost:5173").rstrip("/")

# Other origins allowed to call the API, comma-separated. Not needed when the API serves the client.
CORS_ORIGINS: list[str] = [
    origin.strip().rstrip("/")
    for origin in os.environ.get(
        "CORS_ORIGINS", "" if PRODUCTION else "http://localhost:3000,http://localhost:5173"
    ).split(",")
    if origin.strip()
]

# Outgoing email (for reset links). If SMTP_HOST is empty, emails are NOT sent.
SMTP_HOST: str = os.environ.get("SMTP_HOST", "")
SMTP_PORT: int = int(os.environ.get("SMTP_PORT", "587"))
SMTP_USER: str = os.environ.get("SMTP_USER", "")
SMTP_PASSWORD: str = os.environ.get("SMTP_PASSWORD", "")
SMTP_FROM: str = os.environ.get("SMTP_FROM", "") or SMTP_USER or "no-reply@budget-tracker.local"

# Development without SMTP: "forgot password" hands the reset token back to the browser, which goes
# straight to the new-password screen. Anyone who knows an email could take over that account this
# way, so it is never on in production.
RESET_WITHOUT_EMAIL: bool = not PRODUCTION and not SMTP_HOST

# A code only the app's owner knows. When set, "forgot password" asks for it and, if it matches, hands
# back the reset token instead of emailing a link. Whoever holds it can take over any account.
PASSWORD_RESET_CODE: str = os.environ.get("PASSWORD_RESET_CODE", "").strip()
if PASSWORD_RESET_CODE and len(PASSWORD_RESET_CODE) < 16:
    raise RuntimeError("PASSWORD_RESET_CODE must be at least 16 characters")

# Accounts that are made Admin on every start, comma-separated. An account must already exist: signing
# up with one of these emails grants nothing, because emails aren't verified.
ADMIN_EMAILS: list[str] = [
    email.strip().lower() for email in os.environ.get("ADMIN_EMAILS", "").split(",") if email.strip()
]

# A request header in which the host's edge puts the visitor's address, for rate limiting. Without it
# the last X-Forwarded-For entry is used.
CLIENT_IP_HEADER: str = os.environ.get("CLIENT_IP_HEADER", "")

# "Sign in with Google" through Firebase. The web config of the Firebase project; the browser is
# sent these, so they identify the project rather than protect it. Off unless the first four are set.
_FIREBASE_ENV = {
    "apiKey": "FIREBASE_API_KEY",
    "authDomain": "FIREBASE_AUTH_DOMAIN",
    "projectId": "FIREBASE_PROJECT_ID",
    "appId": "FIREBASE_APP_ID",
    "storageBucket": "FIREBASE_STORAGE_BUCKET",
    "messagingSenderId": "FIREBASE_MESSAGING_SENDER_ID",
    "measurementId": "FIREBASE_MEASUREMENT_ID",
}
_firebase = {key: os.environ.get(name, "").strip() for key, name in _FIREBASE_ENV.items()}
FIREBASE_CONFIG: dict[str, str] | None = (
    {key: value for key, value in _firebase.items() if value}
    if all(_firebase[key] for key in ("apiKey", "authDomain", "projectId", "appId"))
    else None
)

# The refresh token travels in an HttpOnly cookie. Secure (HTTPS only) by default in production.
COOKIE_SECURE: bool = _bool("COOKIE_SECURE", PRODUCTION)
