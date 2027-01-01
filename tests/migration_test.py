"""The migration that turns numbered ids into GUIDs keeps every row and every link.

    python tests/migration_test.py

It runs on a throwaway SQLite file. Set MIGRATION_DATABASE_URL to run it on an EMPTY PostgreSQL
database instead (CI does). A database that already has tables is refused, never wiped.
"""

import os
import sys
import tempfile
import unittest
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

# Set before anything imports config: real environment variables win over server/.env.
_DIR = tempfile.TemporaryDirectory()
os.environ["DATABASE_URL"] = os.environ.get(
    "MIGRATION_DATABASE_URL", f"sqlite:///{Path(_DIR.name) / 'migration.db'}"
)
os.environ["SECRET_KEY"] = "unit-tests-only-not-a-real-secret-key"
os.environ["APP_ENV"] = "development"
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import MetaData, inspect, select, text
from sqlalchemy.exc import IntegrityError

import entities  # noqa: F401  (registers every table)
from database import Base, SessionLocal, alembic_config, engine
from entities.card import Card
from entities.transaction import Transaction
from entities.user import User

START = datetime(2026, 3, 1, 8, 0, tzinfo=timezone.utc)


def rows_before() -> dict[str, list[dict]]:
    """A row or two in every table, linked the way the app links them. Parents come first."""

    def row(number: int, **values) -> dict:
        made = START + timedelta(days=number)
        return {"id": number, "date_created": made, "date_updated": made, "is_active": True, **values}

    def person(number: int, name: str) -> dict:
        return row(number, first_name=name, last_name="Tester", email=f"{name}@example.com",
                   hashed_password="x", google_uid=None)

    return {
        "users": [person(1, "ana"), person(2, "ben")],
        "pages": [row(1, key="dashboard", name="Dashboard")],
        "roles": [row(1, name="Tester", description="For this test")],
        "user_roles": [row(1, user_id=1, role_id=1)],
        "role_page_permissions": [
            row(1, role_id=1, page_id=1, can_view=True, can_create=False, can_edit=False,
                can_delete=False)
        ],
        "page_visits": [row(1, user_id=1, page_id=1, allowed=True)],
        "refresh_tokens": [
            row(1, user_id=1, token_hash="a" * 64, expires_at=START, revoked=False)
        ],
        "password_reset_tokens": [
            row(1, user_id=1, token_hash="b" * 64, expires_at=START, used=False)
        ],
        "audit_logs": [
            {"audit_id": 1, "payload": {"path": "/banks"}, "success": True, "sent_by_user_id": 1,
             "date_created": START, "date_updated": START, "is_active": True},
            {"audit_id": 2, "payload": {}, "success": False, "sent_by_user_id": None,
             "date_created": START, "date_updated": START, "is_active": True},
        ],
        "banks": [row(3, user_id=1, name="BDO", icon="bank", balance=Decimal("100.00"))],
        "budgets": [row(4, user_id=1, name="Groceries", current_amount=Decimal("500.00"))],
        "categories": [row(5, user_id=1, name="Food")],
        "cards": [
            row(6, user_id=1, budget_id=4, bank_id=3, name="Debit", icon="wallet2",
                amount=Decimal("200.00"))
        ],
        "balances": [row(1, card_id=6, amount=Decimal("80.00"))],
        "budget_limits": [row(1, budget_id=4, category_id=5, amount=Decimal("300.00"))],
        "goals": [
            row(7, user_id=1, name="Trip", icon="airplane", target_amount=Decimal("1000.00"),
                start_date=date(2026, 3, 1), target_date=date(2027, 6, 1), is_achieved=False)
        ],
        "goal_budgets": [row(1, user_id=1, goal_id=7, budget_id=4)],
        "goal_expenses": [
            row(1, user_id=1, goal_id=7, description="Ticket", amount=Decimal("400.00"), is_paid=False)
        ],
        "recurring_transactions": [
            row(1, user_id=1, description="Rent", amount=Decimal("50.00"), type="expense",
                category="Food", frequency="monthly", start_date=date(2026, 3, 1), end_date=None,
                next_run_date=date(2026, 4, 1), occurrences_generated=1)
        ],
        "transactions": [
            row(number, user_id=1, description=description, amount=Decimal("30.00"),
                type="expense", category="Food", transaction_date=START, **links)
            for number, description, links in (
                (8, "lunch", {"category_id": 5, "budget_id": 4, "card_id": 6, "bank_id": 3}),
                (9, "snack", {"category_id": None, "budget_id": None, "card_id": None,
                              "bank_id": None}),
            )
        ],
        "debtors": [row(1, user_id=2, first_name="Cy", last_name="Cruz", contact_no=None)],
    }


def reflected() -> MetaData:
    metadata = MetaData()
    metadata.reflect(engine)
    return metadata


def insert(rows: dict[str, list[dict]]) -> None:
    metadata = reflected()
    with engine.begin() as connection:
        for name, values in rows.items():
            table = metadata.tables[name]
            # Columns a table has that a row doesn't mention are left to their defaults.
            connection.execute(
                table.insert(), [{k: v for k, v in row.items() if k in table.c} for row in values]
            )


def counts() -> dict[str, int]:
    with engine.connect() as connection:
        return {
            name: connection.execute(text(f"SELECT COUNT(*) FROM {name}")).scalar_one()
            for name in inspect(connection).get_table_names()
            if name != "alembic_version"
        }


def carried_over(before: dict[str, int]) -> dict[str, int]:
    """The row counts now, for the tables there were before (later revisions add more)."""
    now = counts()
    return {name: now[name] for name in before}


class GuidMigrationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        existing = inspect(engine).get_table_names()
        if existing:
            raise RuntimeError(f"Refusing to run: the database already has tables: {existing}")

    @classmethod
    def tearDownClass(cls):
        engine.dispose()
        _DIR.cleanup()

    def assert_links(self) -> None:
        with SessionLocal() as session:
            lunch = session.scalars(select(Transaction).where(Transaction.description == "lunch")).one()
            self.assertEqual(
                (lunch.card_name, lunch.bank_name, lunch.budget_name), ("Debit", "BDO", "Groceries")
            )
            self.assertEqual(session.get(User, lunch.user_id).first_name, "ana")
            card = session.get(Card, lunch.card_id)
            self.assertEqual((card.bank_id, card.budget_id), (lunch.bank_id, lunch.budget_id))
            self.assertEqual(card.available, Decimal("50.00"))  # 80 on it, 30 spent
            # The new ids keep the order rows were added in.
            names = [u.first_name for u in session.scalars(select(User).order_by(User.id))]
            self.assertEqual(names, ["ana", "ben"])
            for model in (User, Card, Transaction):
                self.assertIsInstance(session.scalars(select(model.id)).first(), uuid.UUID)

    def test_rows_and_links_survive_there_and_back(self):
        command.upgrade(alembic_config(), "0004")
        insert(rows_before())
        before = counts()

        command.upgrade(alembic_config(), "head")
        self.assertEqual(carried_over(before), before)
        self.assert_links()
        with engine.connect() as connection:
            self.assertEqual(compare_metadata(MigrationContext.configure(connection), Base.metadata), [])

        command.downgrade(alembic_config(), "0004")
        self.assertEqual(counts(), before)
        with engine.connect() as connection:
            ids = connection.execute(text("SELECT id FROM transactions ORDER BY id")).scalars().all()
            self.assertEqual(ids, [1, 2])
        command.upgrade(alembic_config(), "head")
        self.assertEqual(carried_over(before), before)
        self.assert_links()

        # The rules that live in the database are still there.
        with self.assertRaises(IntegrityError), engine.begin() as connection:
            connection.execute(text("UPDATE balances SET amount = -1"))
        with engine.begin() as connection:
            connection.execute(text("DELETE FROM users"))
        left = counts()
        self.assertEqual((left["transactions"], left["cards"], left["balances"]), (0, 0, 0))
        self.assertEqual(left["audit_logs"], before["audit_logs"])  # history outlives the account


if __name__ == "__main__":
    unittest.main()
