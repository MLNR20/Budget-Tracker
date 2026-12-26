"""Checks the ID token Firebase gives the browser after a Google sign-in."""

from dataclasses import dataclass

import jwt

from services.exceptions import AuthenticationError

# Google's public keys for Firebase ID tokens. Fetched when first needed, then cached.
_KEYS = jwt.PyJWKClient(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
    timeout=10,
)


@dataclass(frozen=True)
class GoogleIdentity:
    uid: str
    email: str
    first_name: str
    last_name: str


def verify_google_id_token(token: str, project_id: str) -> GoogleIdentity:
    """Who the token says signed in, if Firebase signed it for this project."""
    failed = AuthenticationError("Google sign-in failed. Try again.")
    try:
        claims = jwt.decode(
            token,
            _KEYS.get_signing_key_from_jwt(token).key,
            algorithms=["RS256"],
            audience=project_id,
            issuer=f"https://securetoken.google.com/{project_id}",
            options={"require": ["exp", "iat", "aud", "iss", "sub"]},
            leeway=30,  # clocks differ a little
        )
    except jwt.PyJWTError:
        raise failed from None

    provider = (claims.get("firebase") or {}).get("sign_in_provider")
    email = str(claims.get("email") or "").strip().lower()
    uid = str(claims.get("sub") or "")
    # Only an address Google has verified may name an account here.
    if provider != "google.com" or claims.get("email_verified") is not True or not email or not uid:
        raise failed

    first, _, last = str(claims.get("name") or "").strip().partition(" ")
    return GoogleIdentity(
        uid=uid,
        email=email,
        first_name=(first or email.split("@")[0])[:50],
        last_name=(last.strip() or "-")[:50],
    )
