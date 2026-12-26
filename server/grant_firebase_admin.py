"""Give a Firebase user the custom claim `admin: true`.

    pip install firebase-admin
    python grant_firebase_admin.py someone@example.com path/to/service-account.json

The app takes roles from its own database (see grant_admin.py) and never reads this claim. The
person must have used "Sign in with Google" once, so that Firebase has a user for them. Get the key
under Project settings > Service accounts in the Firebase console; keep it out of the repository.
"""
import sys


def main(email: str, key_file: str) -> int:
    # Imported here: only this script needs it, so it isn't in requirements.txt.
    import firebase_admin
    from firebase_admin import auth, credentials

    firebase_admin.initialize_app(credentials.Certificate(key_file))
    try:
        user = auth.get_user_by_email(email)
    except auth.UserNotFoundError:
        print(f"Firebase has no user for {email}. Sign in with Google in the app first.")
        return 1
    auth.set_custom_user_claims(user.uid, {**(user.custom_claims or {}), "admin": True})
    print(f"{email} now has the admin claim in Firebase.")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    sys.exit(main(sys.argv[1], sys.argv[2]))
