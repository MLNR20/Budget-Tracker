import logging
from dataclasses import dataclass
from typing import Callable
from uuid import UUID

from sqlalchemy.orm import Session

from entities.page_visit import PageVisit
from repositories import PageRepository, PageVisitRepository

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class PageEvent:
    user_id: UUID
    page_key: str
    allowed: bool


class PageListener:
    """Hears every page a user opens, anywhere in the app, and records it."""

    def __init__(self, session_factory: Callable[[], Session]):
        self.session_factory = session_factory

    def __call__(self, event: PageEvent) -> None:
        # Never raises: opening a page must not fail because it couldn't be recorded.
        try:
            with self.session_factory() as session:
                page = PageRepository(session).first(key=event.page_key)
                if page is not None:
                    PageVisitRepository(session).add(
                        PageVisit(user_id=event.user_id, page_id=page.id, allowed=event.allowed)
                    )
        except Exception:
            logger.exception("Could not record a visit to %s", event.page_key)
