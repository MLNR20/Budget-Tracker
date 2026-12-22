import logging

from sqlalchemy.orm import Session

from entities.role import ADMIN_ROLE
from repositories import RoleRepository, UserRepository, UserRoleRepository
from services.role_service import RoleService

logger = logging.getLogger(__name__)


def grant_configured_admins(db: Session, emails: list[str]) -> None:
    """Make each configured account an Admin (see `ADMIN_EMAILS`). Run on every start.

    Only accounts that already exist and are active are touched, so signing up with one of these
    emails gets nobody anything. A listed account that was given another role is made Admin again.
    """
    if not emails:
        return
    users = UserRepository(db)
    roles = RoleService(RoleRepository(db), UserRoleRepository(db))
    granted = 0
    for email in emails:
        user = users.get_by_email(email)
        if user is None or not user.is_active or roles.is_admin(user.id):
            continue
        roles.grant(user.id, ADMIN_ROLE)
        granted += 1
    if granted:
        logger.info("Made %d account(s) from ADMIN_EMAILS an Admin.", granted)
