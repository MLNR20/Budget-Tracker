from enum import Enum
from typing import Generic, TypeVar

from pydantic import BaseModel

DEFAULT_PAGE_SIZE = 10  # rows per page unless the client asks for another size
MAX_PAGE_SIZE = 100

T = TypeVar("T")


class SortDirection(str, Enum):
    asc = "asc"
    desc = "desc"


class PageParams(BaseModel):
    """What a client may ask of any paged list."""

    page: int = 1
    page_size: int = DEFAULT_PAGE_SIZE
    search: str | None = None
    sort_by: str | None = None  # each list has its own whitelist; None = the list's default order
    sort_dir: SortDirection = SortDirection.asc


class Page(BaseModel, Generic[T]):
    """One page of results plus what a client needs to draw a pager."""

    items: list[T]
    total: int  # rows matching the search/filters, across all pages
    page: int  # the page actually returned (clamped to the last page)
    page_size: int
    pages: int  # at least 1, even when there are no rows
