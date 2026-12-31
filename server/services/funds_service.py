from uuid import UUID
from decimal import Decimal

from entities.bank import Bank
from entities.card import Card
from repositories import BankRepository, CardRepository
from schemas import BankSource, CardSource, MoneySources
from services.exceptions import BusinessRuleError, NotFoundError


class FundsService:
    """The cards and banks that transactions are paid from."""

    def __init__(self, cards: CardRepository, banks: BankRepository):
        self.cards = cards
        self.banks = banks

    def card(self, card_id: UUID, user_id: UUID) -> Card:
        card = self.cards.get_for_user(card_id, user_id)
        if card is None:
            raise NotFoundError("Card not found", field="card_id")
        return card

    def bank(self, bank_id: UUID, user_id: UUID) -> Bank:
        bank = self.banks.get_for_user(bank_id, user_id)
        if bank is None:
            raise NotFoundError("Bank not found", field="bank_id")
        return bank

    def options(self, user_id: UUID) -> MoneySources:
        return MoneySources(
            cards=[
                CardSource(
                    id=c.id, name=c.name, budget_id=c.budget_id, available=c.available,
                    bank_name=c.bank.name if c.bank else None,
                )
                for c in self.cards.list_for_user(user_id, limit=5000)
            ],
            banks=[
                BankSource(id=b.id, name=b.name, available=b.available)
                for b in self.banks.list(limit=5000, order_by=(Bank.name.asc(),), user_id=user_id)
            ],
        )

    def ensure_covers(self, source: Card | Bank, effect: Decimal, before: Decimal) -> None:
        """Refuse a change that would leave a card or bank below zero.

        `effect` is what the transaction will do to it (negative for an expense) and `before` what
        the same transaction does to it now. Only a change for the worse is checked.
        """
        if effect >= before:
            return
        repository = self.cards if isinstance(source, Card) else self.banks
        repository.lock(source.id)  # two expenses at once can't both pass
        repository.refresh(source)
        left = source.available - before
        if left + effect < 0:
            raise BusinessRuleError(
                f"Not enough in {source.name}: only ₱{max(left, Decimal(0)):,.2f} is available.",
                field="amount",
            )
