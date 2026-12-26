import secrets
from datetime import datetime, timedelta, timezone
from typing import Callable

from entities.base_entity import utc_now
from entities.user import User
from repositories import PasswordResetTokenRepository, RefreshTokenRepository, UserRepository
from security import (
    hash_password,
    hash_refresh_token,
    verify_password,
)
from services.exceptions import AuthenticationError, BusinessRuleError
from services.google_identity import GoogleIdentity
from services.rate_limiter import PASSWORD_CHECK_BY_USER, limiter
from services.session_token_factory import SessionTokenFactory, TokenPair

# Two requests can race with the same refresh token (e.g. two tabs). A token rotated this recently
# is simply rejected; replaying one rotated longer ago is treated as theft and kills all sessions.
REUSE_GRACE = timedelta(seconds=10)


def _aware(value: datetime) -> datetime:
    # SQLite returns naive datetimes; everything here is UTC.
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


class AuthService:
    def __init__(
        self,
        users: UserRepository,
        tokens: RefreshTokenRepository,
        reset_tokens: PasswordResetTokenRepository,
    ):
        self.users = users
        self.tokens = tokens
        self.reset_tokens = reset_tokens

    def login(self, email: str, password: str) -> TokenPair:
        user = self.users.get_by_email(email)
        valid = verify_password(password, user.hashed_password if user else None)
        if not user or not valid or not user.is_active:
            raise AuthenticationError("Incorrect email or password")
        return self._start_session(user)

    def google_sign_in(
        self, identity: GoogleIdentity, before_create: Callable[[], None]
    ) -> tuple[TokenPair, bool]:
        """Sign in a verified Google user, creating their account the first time.

        Returns the tokens and whether the account is new. `before_create` may raise to stop that.
        """
        user = self.users.get_by_google_uid(identity.uid)
        created = user is None
        if created:
            # Emails of password accounts aren't verified, so someone else could have signed up
            # with this address first. Linking to it would let them share the account.
            if self.users.get_by_email(identity.email):
                raise BusinessRuleError(
                    "An account with this email already exists. Log in with your password, "
                    "then connect Google from your Profile."
                )
            before_create()
            user = self.users.add(
                User(
                    first_name=identity.first_name,
                    last_name=identity.last_name,
                    email=identity.email,
                    # Nobody knows it. "Forgot password?" sets one if it is ever wanted.
                    hashed_password=hash_password(secrets.token_urlsafe(32)),
                    google_uid=identity.uid,
                )
            )
        elif not user.is_active:
            raise AuthenticationError("This account is no longer active")
        return self._start_session(user), created

    def connect_google(self, user: User, identity: GoogleIdentity, current_password: str) -> User:
        """Let a signed-in user sign in with Google too.

        The password proves they own the account, and Google proves they own its email.
        """
        self.confirm_password(user, current_password)
        if identity.email != user.email.lower():
            raise BusinessRuleError("Choose the Google account that has the same email as this one.")
        owner = self.users.get_by_google_uid(identity.uid)
        if owner and owner.id != user.id:
            raise BusinessRuleError("That Google account is already connected to another account.")
        return self.users.update(user, {"google_uid": identity.uid})

    def refresh(self, raw_token: str) -> TokenPair:
        """Exchange a valid refresh token for a new access token AND a new refresh token."""
        stored = self.tokens.get_by_hash(hash_refresh_token(raw_token))
        if stored is None:
            raise AuthenticationError("Invalid refresh token")

        now = utc_now()
        if stored.revoked_at is not None:
            if now - _aware(stored.revoked_at) > REUSE_GRACE:
                self.tokens.revoke_all_for_user(stored.user_id)  # reuse detected
            raise AuthenticationError("Refresh token is no longer valid")
        if _aware(stored.expires_at) <= now:
            raise AuthenticationError("Refresh token expired")

        user = self.users.get(stored.user_id)
        if user is None or not user.is_active:
            self.tokens.revoke_all_for_user(stored.user_id)
            raise AuthenticationError("Account is not active")

        pair, row = SessionTokenFactory.create(user)
        self.tokens.rotate(stored, row)
        return pair

    def logout(self, raw_token: str | None) -> int | None:
        """Revoke this session's refresh token. Always succeeds (idempotent).

        Returns whose session it ended, or None if there was none to end.
        """
        if not raw_token:
            return None
        stored = self.tokens.get_by_hash(hash_refresh_token(raw_token))
        if stored is None or stored.revoked_at is not None:
            return None
        self.tokens.revoke(stored)
        return stored.user_id

    def confirm_password(self, user: User, password: str) -> None:
        """Check a signed-in user's password before a sensitive change. Failures are limited."""
        key = str(user.id)
        limiter.acquire((PASSWORD_CHECK_BY_USER, key))
        if not verify_password(password, user.hashed_password):
            # A rule error (422), not an authentication error: a 401 would make the client think
            # its session had expired and sign the user out.
            raise BusinessRuleError("Your current password is incorrect.", field="current_password")
        limiter.clear(PASSWORD_CHECK_BY_USER, key)

    def cancel_reset_links(self, user: User) -> None:
        """After an email or password change, reset links already sent must stop working."""
        self.reset_tokens.mark_all_used_for_user(user.id)

    def change_password(self, user: User, current_password: str, new_password: str) -> None:
        """For a signed-in user who knows their current password (see PasswordResetService otherwise)."""
        self.confirm_password(user, current_password)
        if current_password == new_password:
            raise BusinessRuleError("Choose a password different from your current one.", field="new_password")
        self.users.update(user, {"hashed_password": hash_password(new_password)})
        self.cancel_reset_links(user)
        # Like a reset: sign out everywhere, so a stolen session can't outlive the change.
        self.tokens.revoke_all_for_user(user.id)

    def deactivate(self, user: User, current_password: str) -> None:
        """Soft delete of a user's own account: it is kept, but can no longer sign in."""
        self.confirm_password(user, current_password)
        self.users.update(user, {"is_active": False})
        self.tokens.revoke_all_for_user(user.id)

    def _start_session(self, user: User) -> TokenPair:
        self.tokens.delete_expired()
        pair, row = SessionTokenFactory.create(user)
        self.tokens.add(row)
        return pair
