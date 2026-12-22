"""Paging for any model: one service wraps a repository and builds `Page`s from it."""

from math import ceil
from typing import Any, Callable, Generic, Sequence, TypeVar

from pydantic import BaseModel

from entities.base_entity import BaseEntity
from repositories import BaseRepository
from schemas.pagination import DEFAULT_PAGE_SIZE, Page, PageParams, SortDirection
from services.exceptions import BusinessRuleError

E = TypeVar("E", bound=BaseEntity)
R = TypeVar("R")


class PaginationService(Generic[E, R]):
    """Pages, searches and sorts the rows of one repository.

    The repository decides what can be searched (`searchable`) and sorted (`sortable`); this
    service validates the request, asks for the page and wraps it in a `Page`. A page holds
    `DEFAULT_PAGE_SIZE` (10) rows unless the request names another size.

        PaginationService(self.banks, BankResponse).page(params, user_id=user_id)

    Pass `response_model` (a Pydantic model with `from_attributes`) to turn each row into it, or
    give `page` a `to_items` function when a row needs more than that, such as extra lookups.
    """

    def __init__(self, repository: BaseRepository[E], response_model: type[BaseModel] | None = None):
        self.repository = repository
        self.response_model = response_model

    def page(
        self,
        params: PageParams,
        to_items: Callable[[Sequence[E]], Sequence[R]] | None = None,
        **filters: Any,
    ) -> Page[R]:
        """One page for `params`. Filters that are None are ignored.

        `to_items` receives only the rows of this page, so extra lookups cost nothing for the rest.
        """
        convert = to_items or self._default_items
        self._check_sort(params.sort_by)
        # Ten rows unless a real size was asked for; a zero would also divide by zero below.
        page_size = params.page_size if params.page_size >= 1 else DEFAULT_PAGE_SIZE

        rows, total, page = self.repository.paginate(
            page=params.page,
            page_size=page_size,
            search=(params.search or "").strip() or None,
            sort_by=params.sort_by,
            descending=params.sort_dir is SortDirection.desc,
            **{name: value for name, value in filters.items() if value is not None},
        )
        return Page(
            items=list(convert(rows)),
            total=total,
            page=page,
            page_size=page_size,
            pages=max(1, ceil(total / page_size)),
        )

    def _check_sort(self, sort_by: str | None) -> None:
        if sort_by and sort_by not in self.repository.sortable:
            allowed = ", ".join(sorted(self.repository.sortable))
            raise BusinessRuleError(f"Can't sort by '{sort_by}'. Use one of: {allowed}")

    def _default_items(self, rows: Sequence[E]) -> list[R]:
        if self.response_model is None:
            raise TypeError("Give PaginationService a response_model, or page() a to_items")
        return [self.response_model.model_validate(row) for row in rows]
