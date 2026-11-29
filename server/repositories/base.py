from math import ceil
from typing import Any, Generic, Sequence, TypeVar

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from entities.base_entity import BaseEntity

T = TypeVar("T", bound=BaseEntity)


class BaseRepository(Generic[T]):
    """Generic CRUD repository. Subclass and set `model`, then add entity-specific queries."""

    model: type[T]
    # Used by `paginate`. Public sort name -> column; columns matched by `search`; the order used
    # when no sort is asked for.
    sortable: dict[str, Any] = {}
    searchable: tuple[Any, ...] = ()
    default_order: tuple[Any, ...] = ()

    def __init__(self, session: Session):
        self.session = session

    def get(self, entity_id: int) -> T | None:
        return self.session.get(self.model, entity_id)

    def list(
        self, skip: int = 0, limit: int = 100, order_by: Sequence[Any] = (), **filters: Any
    ) -> Sequence[T]:
        stmt = select(self.model).filter_by(**filters)
        if order_by:
            stmt = stmt.order_by(*order_by)
        return self.session.scalars(stmt.offset(skip).limit(limit)).all()

    def paginate(
        self,
        page: int,
        page_size: int,
        search: str | None = None,
        sort_by: str | None = None,
        descending: bool = False,
        **filters: Any,
    ) -> tuple[Sequence[T], int, int]:
        """Return `(rows, total, page)`. A page past the end is clamped to the last page, so
        deleting the only row on the last page doesn't leave the caller looking at nothing.

        `sort_by` must be a key of `sortable` (the service layer checks this).
        """
        stmt = select(self.model).filter_by(**filters)
        if search and self.searchable:
            # autoescape: "%" and "_" typed by the user are matched literally.
            stmt = stmt.where(
                or_(*(column.icontains(search, autoescape=True) for column in self.searchable))
            )
        total = self.session.scalar(select(func.count()).select_from(stmt.subquery()))
        page = min(page, max(1, ceil(total / page_size)))

        if sort_by:
            keys = (self.sortable[sort_by], self.model.id)  # id breaks ties: stable pages
            order = tuple(k.desc() if descending else k.asc() for k in keys)
        else:
            order = self.default_order or (self.model.id.asc(),)

        offset = (page - 1) * page_size
        rows = self.session.scalars(stmt.order_by(*order).offset(offset).limit(page_size)).all()
        return rows, total, page

    def first(self, **filters: Any) -> T | None:
        return self.session.scalars(select(self.model).filter_by(**filters).limit(1)).first()

    def add(self, entity: T) -> T:
        self.session.add(entity)
        self.session.commit()
        self.session.refresh(entity)
        return entity

    def update(self, entity: T, values: dict[str, Any]) -> T:
        for field, value in values.items():
            setattr(entity, field, value)
        self.session.commit()
        self.session.refresh(entity)
        return entity

    def delete(self, entity: T) -> None:
        """Hard delete. For soft delete, update `is_active` to False instead."""
        self.session.delete(entity)
        self.session.commit()
