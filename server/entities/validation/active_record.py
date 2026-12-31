"""At most one ACTIVE record of a type per name. Soft-deleted records don't count."""

import uuid
from typing import Callable, Generic, TypeVar

from sqlalchemy import Index, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from entities.base_entity import BaseEntity

T = TypeVar("T", bound=BaseEntity)
R = TypeVar("R")


class DuplicateActiveRecordError(Exception):
    """An active record already has this value. Answered with a 422 (see main.py)."""

    def __init__(self, message: str, field: str):
        super().__init__(message)
        self.message = message
        self.field = field


def active_unique_index(name: str, column) -> Index:
    """The database's side of the rule: unique among active rows, ignoring case."""
    active = column.class_.is_active
    return Index(name, func.lower(column), unique=True, sqlite_where=active, postgresql_where=active)


class ActiveRecordValidator(Generic[T]):
    """Checks one entity type, e.g. `ActiveRecordValidator(session, Role)`.

    The entity should also declare `active_unique_index` on the same column, which stops two
    requests that pass the check at the same moment.
    """

    def __init__(self, session: Session, model: type[T], field: str = "name"):
        self.session = session
        self.model = model
        self.field = field
        self.column = getattr(model, field)

    def ensure_available(self, value: str, exclude_id: uuid.UUID | None = None) -> None:
        """Raise if an active record other than `exclude_id` already has `value`."""
        stmt = select(self.column).where(
            func.lower(self.column) == func.lower(value), self.model.is_active
        )
        if exclude_id is not None:
            stmt = stmt.where(self.model.id != exclude_id)
        existing = self.session.scalars(stmt.limit(1)).first()
        if existing is not None:
            raise self._duplicate(existing)

    def save(self, value: str, write: Callable[[], R], exclude_id: uuid.UUID | None = None) -> R:
        """Run `write` only if `value` is available."""
        self.ensure_available(value, exclude_id)
        try:
            return write()
        except IntegrityError:
            self.session.rollback()
            self.ensure_available(value, exclude_id)  # another request got there first
            raise

    def _duplicate(self, existing: str) -> DuplicateActiveRecordError:
        kind = self.model.__name__.lower()
        return DuplicateActiveRecordError(
            f'There is already an active {kind} called "{existing}".', self.field
        )
