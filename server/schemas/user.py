from uuid import UUID
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class UserCreate(BaseModel):
    first_name: str = Field(min_length=1, max_length=50)
    last_name: str = Field(min_length=1, max_length=50)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class UserUpdate(BaseModel):
    """Profile details. The password is changed through `ChangePasswordRequest` only."""

    # Refuse unknown fields, so a `password` sent here is an error rather than silently dropped.
    model_config = ConfigDict(extra="forbid")

    first_name: str | None = Field(default=None, min_length=1, max_length=50)
    last_name: str | None = Field(default=None, min_length=1, max_length=50)
    email: EmailStr | None = None
    current_password: str | None = Field(default=None, max_length=128)  # to change the email


class UserResponse(BaseModel):
    """Public view of a user. Never includes the password or its hash."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    first_name: str
    last_name: str
    email: EmailStr
    date_created: datetime
    date_updated: datetime
    is_active: bool
    google_connected: bool = False


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class DeactivateAccountRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr
    reset_code: str | None = Field(default=None, max_length=200)  # see PASSWORD_RESET_CODE


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=8, max_length=128)


class Message(BaseModel):
    detail: str


class ForgotPasswordResponse(Message):
    # Only with the right reset code, or in development without SMTP.
    reset_token: str | None = None


class ResetOptions(BaseModel):
    code_required: bool


class Token(BaseModel):
    """Body of login/refresh responses. The refresh token is NOT here: it is an HttpOnly cookie."""

    access_token: str
    token_type: str = "bearer"
    expires_in: int  # seconds until the access token expires


class GoogleSignInRequest(BaseModel):
    id_token: str = Field(min_length=1, max_length=4096)  # from Firebase


class ConnectGoogleRequest(GoogleSignInRequest):
    current_password: str = Field(min_length=1, max_length=128)


class GoogleToken(Token):
    created: bool  # whether this sign-in made the account


class FirebaseConfig(BaseModel):
    config: dict[str, str] | None  # None: Google sign-in is not set up


class RefreshTokenResponse(BaseModel):
    """A sign-in session. Never includes the token or its hash."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    expires_at: datetime
    revoked_at: datetime | None
    date_created: datetime
    date_updated: datetime
    is_active: bool


class PasswordResetTokenResponse(BaseModel):
    """A "forgot password" request. Never includes the token or its hash."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    expires_at: datetime
    used_at: datetime | None
    date_created: datetime
    date_updated: datetime
    is_active: bool
