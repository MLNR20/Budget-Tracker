from datetime import datetime, timedelta, timezone

from config import FRONTEND_URL, PASSWORD_RESET_EXPIRE_MINUTES
from entities.base_entity import utc_now
from entities.password_reset_token import PasswordResetToken
from entities.user import User
from repositories import PasswordResetTokenRepository, RefreshTokenRepository, UserRepository
from security import generate_token, hash_password, hash_token
from services.email_service import send_password_reset_email
from services.exceptions import BusinessRuleError

# At most one reset email per account in this window, so the form can't be used to spam someone.
RESET_REQUEST_COOLDOWN = timedelta(seconds=60)


def _aware(value: datetime) -> datetime:
    # SQLite returns naive datetimes; everything here is UTC.
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


class PasswordResetService:
    """Forgot / reset password, for someone who is not signed in."""

    def __init__(
        self,
        users: UserRepository,
        tokens: RefreshTokenRepository,
        reset_tokens: PasswordResetTokenRepository,
    ):
        self.users = users
        self.tokens = tokens
        self.reset_tokens = reset_tokens

    def email_reset_link(self, email: str) -> None:
        """Email a reset link if the account exists. Silent either way.

        The caller must not let the outcome (or its timing) reach the client, otherwise this
        would reveal which emails have accounts; routers run it as a background task.
        """
        user = self._active_user(email)
        if user is None:
            return

        recent = self.reset_tokens.latest_for_user(user.id)
        if recent is not None and utc_now() - _aware(recent.date_created) < RESET_REQUEST_COOLDOWN:
            return

        # The token goes in the URL fragment (#...), which browsers never send to any server,
        # so it can't end up in access logs or Referer headers.
        send_password_reset_email(user.email, f"{FRONTEND_URL}/#reset-password={self._new_token(user)}")

    def token_for(self, email: str) -> str | None:
        """A reset token handed straight to the caller, or None if there is no such account.

        It lets the caller take over that account, so only call it in development
        (`config.RESET_WITHOUT_EMAIL`) or after checking `config.PASSWORD_RESET_CODE`.
        """
        user = self._active_user(email)
        return None if user is None else self._new_token(user)

    def reset_password(self, raw_token: str, new_password: str) -> None:
        stored = self.reset_tokens.get_by_hash(hash_token(raw_token))
        invalid = BusinessRuleError("This reset link is invalid or has expired.")
        if stored is None or stored.used_at is not None or _aware(stored.expires_at) <= utc_now():
            raise invalid
        user = self.users.get(stored.user_id)
        if user is None or not user.is_active:
            raise invalid

        self.users.update(user, {"hashed_password": hash_password(new_password)})
        self.reset_tokens.mark_all_used_for_user(user.id)
        # A password reset means "sign out everywhere": kill every refresh token.
        self.tokens.revoke_all_for_user(user.id)

    # ---- helpers ----

    def _active_user(self, email: str) -> User | None:
        user = self.users.get_by_email(email)
        return user if user is not None and user.is_active else None

    def _new_token(self, user: User) -> str:
        self.reset_tokens.delete_expired()
        self.reset_tokens.mark_all_used_for_user(user.id)  # only the newest link works
        raw, token_hash = generate_token()
        self.reset_tokens.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=token_hash,
                expires_at=utc_now() + timedelta(minutes=PASSWORD_RESET_EXPIRE_MINUTES),
            )
        )
        return raw
