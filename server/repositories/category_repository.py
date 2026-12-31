from uuid import UUID
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError

from entities.category import Category
from entities.recurring_transaction import RecurringTransaction
from entities.transaction import Transaction
from repositories.base import BaseRepository


class CategoryRepository(BaseRepository[Category]):
    model = Category
    sortable = {"name": Category.name, "date": Category.date_created}
    searchable = (Category.name,)
    default_order = (Category.name.asc(), Category.id.asc())

    def get_for_user(self, category_id: UUID, user_id: UUID) -> Category | None:
        return self.first(id=category_id, user_id=user_id)

    def list_for_user(self, user_id: UUID) -> list[Category]:
        return list(self.list(limit=1000, order_by=self.default_order, user_id=user_id))

    def by_name(self, user_id: UUID, name: str) -> Category | None:
        stmt = select(Category).where(
            Category.user_id == user_id, func.lower(Category.name) == name.lower()
        )
        return self.session.scalars(stmt.limit(1)).first()

    def count_for_user(self, user_id: UUID) -> int:
        stmt = select(func.count()).select_from(Category).where(Category.user_id == user_id)
        return self.session.scalar(stmt)

    def add_all(self, categories: list[Category]) -> None:
        self.session.add_all(categories)
        try:
            self.session.commit()
        except IntegrityError:  # another request added them first
            self.session.rollback()

    def names_in_use(self, user_id: UUID) -> list[str]:
        """Category names already written on the user's transactions and recurring rules."""
        names: list[str] = []
        for model in (Transaction, RecurringTransaction):
            stmt = select(model.category).where(model.user_id == user_id).distinct()
            names.extend(self.session.scalars(stmt).all())
        return names

    def link_transactions(self, category: Category) -> None:
        """Attach the user's unlinked transactions that carry this category's name."""
        self.session.execute(
            update(Transaction)
            .where(
                Transaction.user_id == category.user_id,
                Transaction.category_id.is_(None),
                func.lower(Transaction.category) == category.name.lower(),
            )
            .values(category_id=category.id, category=category.name)
        )
        self.session.commit()

    def rename(self, category: Category, name: str) -> Category:
        """Rename, carrying the new name to the transactions and recurring rules using it."""
        old = category.name
        category.name = name
        self.session.execute(
            update(Transaction).where(Transaction.category_id == category.id).values(category=name)
        )
        self.session.execute(
            update(RecurringTransaction)
            .where(
                RecurringTransaction.user_id == category.user_id,
                func.lower(RecurringTransaction.category) == old.lower(),
            )
            .values(category=name)
        )
        self.session.commit()
        self.session.refresh(category)
        return category
