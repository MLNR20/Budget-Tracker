from fastapi import APIRouter, Depends, Query

from dependencies import AdminExpenseSvc, Paging, require_admin
from schemas import Page
from schemas.expense import ExpenseResponse, ExpenseSummary

router = APIRouter(prefix="/expenses", tags=["expenses"], dependencies=[Depends(require_admin)])


@router.get("/paged", response_model=Page[ExpenseResponse])
def page_expenses(
    service: AdminExpenseSvc,
    paging: Paging,
    user_id: int | None = None,
    category: str | None = Query(None, max_length=50),
):
    """Every user's expenses, newest first. `search` looks in description and category;
    `sort_by`: date, description, category or amount."""
    return service.page(paging, user_id=user_id, category=category)


@router.get("/summary", response_model=ExpenseSummary)
def summarize_expenses(service: AdminExpenseSvc):
    return service.summary()
