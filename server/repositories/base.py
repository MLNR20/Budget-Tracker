from uuid import UUID
from datetime import date, datetime, time, timedelta, timezone, tzinfo
from math import ceil
from typing import Any, Generic, Sequence, TypeVar

from sqlalchemy import DateTime, func, or_, select
from sqlalchemy.orm import Session

from entities.base_entity import BaseEntity
from schemas.pagination import PageParams, SortDirection

T = TypeVar("T", bound=BaseEntity)


class BaseRepository(Generic[T]):
    """Generic CRUD repository. Subclass and set `model`, then add entity-specific queries."""

    model: type[T]
    # Used by `paginate`. Public sort name -> column; columns matched by `search`; the order used
    # when no sort is asked for.
    sortable: dict[str, Any] = {}
    searchable: tuple[Any, ...] = ()
    default_order: tuple[Any, ...] = ()
    # The `sortable` name of the date that a start date filters on and that ascending/descending
    # orders by when no column is chosen. Lists without it use `date_created`.
    dated: str = "date"

    def __init__(self, session: Session):
        self.session = session

    def get(self, entity_id: UUID) -> T | None:
        return self.session.get(self.model, entity_id)

    def list(
        self, skip: int = 0, limit: int = 100, order_by: Sequence[Any] = (), **filters: Any
    ) -> Sequence[T]:
        stmt = select(self.model).filter_by(**filters)
        if order_by:
            stmt = stmt.order_by(*order_by)
        return self.session.scalars(stmt.offset(skip).limit(limit)).all()

    def paginate_by(
        self, params: PageParams, page_size: int, **filters: Any
    ) -> tuple[Sequence[T], int, int]:
        """`paginate`, asked with a pagination object. Its `sort_dir` puts the items in ascending
        or descending order, by `sort_by` or, when no column is chosen, by their date. With
        neither, the list keeps its own default order.
        """
        direction = params.sort_dir
        return self.paginate(
            page=params.page,
            page_size=page_size,
            search=(params.search or "").strip() or None,
            sort_by=params.sort_by,
            descending=None if direction is None else direction is SortDirection.desc,
            date_from=params.date_from,
            tz=timezone(timedelta(minutes=params.tz_offset_minutes)),
            **filters,
        )

    def _date_column(self) -> Any:
        return self.sortable.get(self.dated, self.model.date_created)

    def paginate(
        self,
        page: int,
        page_size: int,
        search: str | None = None,
        sort_by: str | None = None,
        descending: bool | None = None,
        date_from: date | None = None,
        tz: tzinfo = timezone.utc,
        **filters: Any,
    ) -> tuple[Sequence[T], int, int]:
        """Return `(rows, total, page)`. A page past the end is clamped to the last page, so
        deleting the only row on the last page doesn't leave the caller looking at nothing.

        `sort_by` must be a key of `sortable` (the service layer checks this). `date_from` keeps
        rows dated on or after that day, as seen in `tz`.
        """
        stmt = select(self.model).filter_by(**filters)
        dated = self._date_column()
        if date_from:
            start: date = max(date_from, date(1900, 1, 1))  # a half-typed year can't overflow
            if isinstance(dated.type, DateTime):
                # Stored timestamps are UTC, so compare with that day's midnight in UTC.
                start = datetime.combine(start, time.min, tz).astimezone(timezone.utc)
            stmt = stmt.where(dated >= start)
        if search and self.searchable:
            # autoescape: "%" and "_" typed by the user are matched literally.
            stmt = stmt.where(
                or_(*(column.icontains(search, autoescape=True) for column in self.searchable))
            )
        total = self.session.scalar(select(func.count()).select_from(stmt.subquery()))
        page = min(page, max(1, ceil(total / page_size)))

        if sort_by or descending is not None:
            key = self.sortable[sort_by] if sort_by else dated
            # Rows without a value go last either way; id breaks ties, for stable pages.
            order = (
                key.desc().nulls_last() if descending else key.asc().nulls_last(),
                self.model.id.desc() if descending else self.model.id.asc(),
            )
        else:
            order = self.default_order or (self.model.id.asc(),)

        offset = (page - 1) * page_size
        rows = self.session.scalars(stmt.order_by(*order).offset(offset).limit(page_size)).all()
        return rows, total, page

    def lock(self, entity_id: UUID) -> None:
        """Hold the row until the transaction ends (SQLite ignores this)."""
        self.session.execute(
            select(self.model.id).where(self.model.id == entity_id).with_for_update()
        )

    def refresh(self, entity: T) -> None:
        self.session.refresh(entity)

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
