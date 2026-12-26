from fastapi import APIRouter, HTTPException, status

from config import FIREBASE_CONFIG
from dependencies import AuthSvc, ClientIp, CurrentUser, PermissionSvc, UserRepo
from entities.user import User
from schemas import (
    ChangePasswordRequest,
    ConnectGoogleRequest,
    DeactivateAccountRequest,
    UserCreate,
    UserResponse,
    UserUpdate,
)
from schemas.access import Access
from security import hash_password
from services.exceptions import BusinessRuleError, NotFoundError
from services.google_identity import verify_google_id_token
from services.rate_limiter import REGISTER_BY_IP, limiter

router = APIRouter(prefix="/users", tags=["users"])


@router.post("", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def create_user(data: UserCreate, users: UserRepo, ip: ClientIp):
    limiter.acquire((REGISTER_BY_IP, ip))
    email = data.email.lower()
    if users.get_by_email(email):
        raise HTTPException(status.HTTP_409_CONFLICT, "Email already registered")
    user = User(
        first_name=data.first_name,
        last_name=data.last_name,
        email=email,
        hashed_password=hash_password(data.password),
    )
    return users.add(user)


@router.get("/me", response_model=UserResponse)
def read_me(current_user: CurrentUser):
    return current_user


@router.get("/me/access", response_model=Access)
def read_my_access(current_user: CurrentUser, permissions: PermissionSvc):
    return permissions.access_for(current_user.id)


@router.patch("/me", response_model=UserResponse)
def update_me(data: UserUpdate, current_user: CurrentUser, users: UserRepo, auth: AuthSvc):
    """Changing the email needs `current_password`; the password itself has its own route."""
    values = data.model_dump(exclude_unset=True, exclude_none=True)
    current_password = values.pop("current_password", "")

    if "email" in values:
        values["email"] = values["email"].lower()
    email_changes = "email" in values and values["email"] != current_user.email.lower()
    if email_changes:
        # The email receives password resets, so an access token alone mustn't be able to move it.
        if not current_password:
            raise BusinessRuleError("Enter your current password to change your email.", field="current_password")
        auth.confirm_password(current_user, current_password)
        if users.get_by_email(values["email"]):
            raise HTTPException(status.HTTP_409_CONFLICT, "Email already registered")

    user = users.update(current_user, values)
    if email_changes:
        auth.cancel_reset_links(user)
    return user


@router.post("/me/password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(data: ChangePasswordRequest, current_user: CurrentUser, auth: AuthSvc):
    """Needs the current password. Every session is signed out afterwards, this one included."""
    auth.change_password(current_user, data.current_password, data.new_password)


@router.post("/me/google", response_model=UserResponse)
def connect_google(data: ConnectGoogleRequest, current_user: CurrentUser, auth: AuthSvc):
    """Connect the Google account with this user's email. Needs the current password."""
    if not FIREBASE_CONFIG:
        raise NotFoundError("Google sign-in is not set up.")
    identity = verify_google_id_token(data.id_token, FIREBASE_CONFIG["projectId"])
    return auth.connect_google(current_user, identity, data.current_password)


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
def deactivate_me(data: DeactivateAccountRequest, current_user: CurrentUser, auth: AuthSvc):
    """Needs the current password. The account is kept, but can no longer sign in."""
    auth.deactivate(current_user, data.current_password)
