from uuid import UUID
from decimal import Decimal

from pydantic import BaseModel


class CardSource(BaseModel):
    id: UUID
    name: str
    budget_id: UUID
    bank_name: str | None
    available: Decimal


class BankSource(BaseModel):
    id: UUID
    name: str
    available: Decimal


class MoneySources(BaseModel):
    """Everything a transaction can be paid with."""

    cards: list[CardSource]
    banks: list[BankSource]
