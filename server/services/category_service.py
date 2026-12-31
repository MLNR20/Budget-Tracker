from uuid import UUID
from entities.category import DEFAULT_CATEGORIES, Category
from repositories.category_repository import CategoryRepository
from schemas.category import CategoryCreate, CategoryResponse, CategoryUpdate
from schemas.pagination import Page, PageParams
from services.exceptions import BusinessRuleError, NotFoundError
from services.pagination import PaginationService


class CategoryService:
    """The categories a user files transactions under. Each user has their own list.

    A user with none yet (a new account) is given the usual ones the first time they are needed,
    and the last one can't be deleted, so there is always something to choose.
    """

    def __init__(self, categories: CategoryRepository):
        self.categories = categories

    def ensure_defaults(self, user_id: UUID) -> None:
        if self.categories.count_for_user(user_id):
            return
        names: dict[str, str] = {}
        for name in [*DEFAULT_CATEGORIES, *self.categories.names_in_use(user_id)]:
            names.setdefault(name.lower(), name)
        self.categories.add_all([Category(user_id=user_id, name=name) for name in names.values()])
        for category in self.categories.list_for_user(user_id):
            self.categories.link_transactions(category)

    def options(self, user_id: UUID) -> list[Category]:
        self.ensure_defaults(user_id)
        return self.categories.list_for_user(user_id)

    def page(self, user_id: UUID, params: PageParams) -> Page[CategoryResponse]:
        self.ensure_defaults(user_id)
        return PaginationService(self.categories, CategoryResponse).page(params, user_id=user_id)

    def get(self, category_id: UUID, user_id: UUID) -> Category:
        category = self.categories.get_for_user(category_id, user_id)
        if category is None:
            raise NotFoundError("Category not found")
        return category

    def resolve(self, user_id: UUID, name: str) -> Category:
        """The user's category of this name, for filing something under it."""
        self.ensure_defaults(user_id)
        category = self.categories.by_name(user_id, name.strip())
        if category is None:
            raise BusinessRuleError("Pick one of your categories.", field="category")
        return category

    def ids_by_name(self, user_id: UUID) -> dict[str, UUID]:
        """Lower-cased name -> id."""
        return {c.name.lower(): c.id for c in self.categories.list_for_user(user_id)}

    def create(self, user_id: UUID, data: CategoryCreate) -> Category:
        self.ensure_defaults(user_id)
        self._ensure_name_free(user_id, data.name)
        category = self.categories.add(Category(user_id=user_id, name=data.name))
        self.categories.link_transactions(category)  # e.g. re-creating a deleted one
        return category

    def update(self, category_id: UUID, user_id: UUID, data: CategoryUpdate) -> Category:
        category = self.get(category_id, user_id)
        self._ensure_name_free(user_id, data.name, keeping=category.id)
        return self.categories.rename(category, data.name)

    def delete(self, category_id: UUID, user_id: UUID) -> None:
        """Transactions filed under it keep the name; it just can't be chosen any more."""
        category = self.get(category_id, user_id)
        if self.categories.count_for_user(user_id) == 1:
            raise BusinessRuleError("Keep at least one category.")
        self.categories.delete(category)

    def _ensure_name_free(self, user_id: UUID, name: str, keeping: UUID | None = None) -> None:
        existing = self.categories.by_name(user_id, name)
        if existing is not None and existing.id != keeping:
            raise BusinessRuleError(f'You already have a category named "{existing.name}"', field="name")
