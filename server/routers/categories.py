from uuid import UUID
from fastapi import APIRouter, status

from dependencies import CategorySvc, CurrentUser, Paging, allow
from schemas import Page
from schemas.category import CategoryCreate, CategoryOption, CategoryResponse, CategoryUpdate

router = APIRouter(prefix="/categories", tags=["categories"])


@router.post(
    "", response_model=CategoryResponse, status_code=status.HTTP_201_CREATED,
    dependencies=[allow("categories:create")],
)
def create_category(data: CategoryCreate, current_user: CurrentUser, service: CategorySvc):
    return service.create(current_user.id, data)


@router.get(
    "/options", response_model=list[CategoryOption],
    dependencies=[allow(
        "categories:view", "transactions:view", "recurring:view", "dashboard:view", "budgets:view"
    )],
)
def category_options(current_user: CurrentUser, service: CategorySvc):
    """Every category by name, for the dropdowns on the pages that file things."""
    return service.options(current_user.id)


@router.get("/paged", response_model=Page[CategoryResponse], dependencies=[allow("categories:view")])
def page_categories(current_user: CurrentUser, service: CategorySvc, paging: Paging):
    """`sort_by`: name or date."""
    return service.page(current_user.id, paging)


@router.patch(
    "/{category_id}", response_model=CategoryResponse, dependencies=[allow("categories:edit")]
)
def update_category(
    category_id: UUID, data: CategoryUpdate, current_user: CurrentUser, service: CategorySvc
):
    """Renaming also renames it on the transactions and recurring rules filed under it."""
    return service.update(category_id, current_user.id, data)


@router.delete(
    "/{category_id}", status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[allow("categories:delete")],
)
def delete_category(category_id: UUID, current_user: CurrentUser, service: CategorySvc):
    service.delete(category_id, current_user.id)
