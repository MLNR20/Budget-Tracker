from entities.page import Page
from repositories.base import BaseRepository


class PageRepository(BaseRepository[Page]):
    model = Page
    sortable = {"name": Page.name, "date": Page.date_created}
    searchable = (Page.name, Page.key)
