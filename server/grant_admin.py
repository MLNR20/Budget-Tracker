"""Make an existing account an administrator.

    python grant_admin.py someone@example.com

Run it from the server folder. It changes whichever database DATABASE_URL points at.
"""
import sys

from database import SessionLocal, init_db
from entities.role import ADMIN_ROLE
from repositories import RoleRepository, UserRepository, UserRoleRepository
from services import RoleService


def main(email: str) -> int:
    init_db()
    with SessionLocal() as db:
        user = UserRepository(db).get_by_email(email)
        if user is None or not user.is_active:
            print(f"No active account for {email}. Create it in the app first.")
            return 1
        roles = RoleService(RoleRepository(db), UserRoleRepository(db))
        roles.ensure_built_in_roles()
        roles.grant(user.id, ADMIN_ROLE)
    print(f"{email} is now an Admin. Reload the app to see the Roles and Accounts pages.")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.exit(main(sys.argv[1]))
