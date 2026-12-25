"""Builds the tokens a signed-in session is made of, for both login and refresh."""

from dataclasses import dataclass
from datetime import timedelta

from config import ACCESS_TOKEN_EXPIRE_MINUTES, REFRESH_TOKEN_EXPIRE_DAYS
from entities.base_entity import utc_now
from entities.refresh_token import RefreshToken
from entities.user import User
from security import create_access_token, generate_refresh_token


@dataclass
class TokenPair:
    access_token: str
    refresh_token: str  # raw value, for the cookie only; never stored
    expires_in: int  # access token lifetime in seconds


class SessionTokenFactory:
    @staticmethod
    def create(user: User) -> tuple[TokenPair, RefreshToken]:
        """The pair to hand the client, and the refresh-token row to store (hash only)."""
        raw, token_hash = generate_refresh_token()
        row = RefreshToken(
            user_id=user.id,
            token_hash=token_hash,
            expires_at=utc_now() + timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS),
        )
        pair = TokenPair(
            access_token=create_access_token(user.id),
            refresh_token=raw,
            expires_in=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        )
        return pair, row
