"""Shared paging logic used by every service that offers a paged list."""

from math import ceil
from typing import Any, Callable, Sequence

from repositories import BaseRepository
from schemas.pagination import Page, PageParams, SortDirection
from services.exceptions import BusinessRuleError


def paginate(
    repository: BaseRepository,
    params: PageParams,
    to_items: Callable[[Sequence[Any]], Sequence[Any]],
    **filters: Any,
) -> Page:
    """Fetch one page from `repository` and wrap it in a `Page`.

    `to_items` turns the rows of this page into response objects, so a service only does extra
    lookups for the rows it actually returns. Filters that are None are ignored.
    """
    if params.sort_by and params.sort_by not in repository.sortable:
        allowed = ", ".join(sorted(repository.sortable))
        raise BusinessRuleError(f"Can't sort by '{params.sort_by}'. Use one of: {allowed}")

    rows, total, page = repository.paginate(
        page=params.page,
        page_size=params.page_size,
        search=(params.search or "").strip() or None,
        sort_by=params.sort_by,
        descending=params.sort_dir is SortDirection.desc,
        **{name: value for name, value in filters.items() if value is not None},
    )
    return Page(
        items=to_items(rows),
        total=total,
        page=page,
        page_size=params.page_size,
        pages=max(1, ceil(total / params.page_size)),
    )
