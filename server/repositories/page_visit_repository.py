from uuid import UUID
from datetime import datetime

from sqlalchemy import func, select

from entities.page_visit import PageVisit
from repositories.base import BaseRepository


class PageVisitRepository(BaseRepository[PageVisit]):
    model = PageVisit

    def stats(self, page_ids: list[UUID]) -> dict[UUID, tuple[int, datetime]]:
        """`{page_id: (times opened, last opened)}` for the pages that have been opened."""
        stmt = (
            select(PageVisit.page_id, func.count(), func.max(PageVisit.date_created))
            .where(PageVisit.page_id.in_(page_ids), PageVisit.allowed)
            .group_by(PageVisit.page_id)
        )
        return {page_id: (count, last) for page_id, count, last in self.session.execute(stmt)}
