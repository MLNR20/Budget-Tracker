from entities.page_visit import PageVisit
from sqlalchemy import func, select
from entities.page import Page
from repositories.base import BaseRepository


class PageRepository(BaseRepository[Page]):
    model = Page
    sortable = {
        "name": Page.name,
        "date": Page.date_created,
        "status": Page.is_active,
        "visits": select(func.count())
        .where(PageVisit.page_id == Page.id, PageVisit.allowed)
        .scalar_subquery(),
        "last_opened": select(func.max(PageVisit.date_created))
        .where(PageVisit.page_id == Page.id, PageVisit.allowed)
        .scalar_subquery(),
    }
    searchable = (Page.name, Page.key)
