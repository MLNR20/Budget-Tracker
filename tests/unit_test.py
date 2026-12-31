"""Unit tests for the parts that are quicker to check without a running server.

    python -m unittest discover -s tests -p "unit_test.py"

They use their own throwaway SQLite file, never the database in server/.env.
"""

import os
import sys
import tempfile
import unittest
from datetime import date, datetime, timezone
from decimal import Decimal
from pathlib import Path

# Set before anything imports config: real environment variables win over server/.env.
_DIR = tempfile.TemporaryDirectory()
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_DIR.name) / 'unit.db'}"
os.environ["SECRET_KEY"] = "unit-tests-only-not-a-real-secret-key"
os.environ["APP_ENV"] = "development"
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import inspect, select, text

import entities  # noqa: F401  (registers every table)
from database import Base, SessionLocal, alembic_config, engine, init_db
from entities.role import ADMIN_ROLE, USER_ROLE, Role
from entities.transaction import Transaction, TransactionType
from entities.user import User
from entities.user_role import UserRole
from migrations.baseline_schema import metadata as baseline
from repositories import RoleRepository, TransactionRepository, UserRoleRepository
from schemas.expense import ExpenseResponse
from schemas.pagination import PageParams
from services.exceptions import BusinessRuleError
from services.pagination import PaginationService
from services.reports.list_factory import ListReportFactory, ListReportType
from services.reports.listing import ListReportData
from services.role_service import RoleService


def tearDownModule():
    engine.dispose()
    _DIR.cleanup()


def empty_database() -> None:
    engine.dispose()
    with engine.begin() as connection:
        connection.execute(text("PRAGMA foreign_keys=OFF"))
        for table in inspect(connection).get_table_names():
            connection.execute(text(f'DROP TABLE "{table}"'))
    engine.dispose()  # new connections switch foreign keys back on


def revision() -> str:
    with engine.connect() as connection:
        return MigrationContext.configure(connection).get_current_revision()


def newest_revision() -> str:
    return ScriptDirectory.from_config(alembic_config()).get_current_head()


def new_user(session, email: str) -> User:
    user = User(first_name="Unit", last_name="Test", email=email, hashed_password="x")
    session.add(user)
    session.commit()
    return user


class MigrationTests(unittest.TestCase):
    def setUp(self):
        empty_database()

    def test_new_database_matches_the_models(self):
        init_db()
        self.assertEqual(revision(), newest_revision())
        with engine.connect() as connection:
            differences = compare_metadata(MigrationContext.configure(connection), Base.metadata)
        self.assertEqual(differences, [], "a model changed without a migration")

    def test_starting_again_changes_nothing(self):
        init_db()
        init_db()
        self.assertEqual(revision(), newest_revision())

    def test_database_from_before_migrations_keeps_its_rows(self):
        baseline.create_all(engine)
        with engine.begin() as connection:
            connection.execute(text("DROP INDEX ix_users_google_uid"))
            connection.execute(text("ALTER TABLE users DROP COLUMN google_uid"))
            connection.execute(text("DROP TABLE balances"))
            connection.execute(text(
                "INSERT INTO users (first_name, last_name, email, hashed_password, is_active, "
                "date_created, date_updated) VALUES "
                "('Old', 'Row', 'old@example.com', 'x', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
            ))

        init_db()

        self.assertEqual(revision(), newest_revision())
        self.assertIn("google_uid", [c["name"] for c in inspect(engine).get_columns("users")])
        self.assertTrue(inspect(engine).has_table("balances"))
        with SessionLocal() as session:
            self.assertEqual(session.scalar(select(User.email)), "old@example.com")

    def test_migrations_can_be_undone(self):
        init_db()
        command.downgrade(alembic_config(), "base")
        self.assertFalse(inspect(engine).has_table("users"))
        command.upgrade(alembic_config(), "head")
        self.assertTrue(inspect(engine).has_table("users"))


class RoleTests(unittest.TestCase):
    def setUp(self):
        empty_database()
        init_db()
        self.session = SessionLocal()
        self.addCleanup(self.session.close)
        self.service = RoleService(RoleRepository(self.session), UserRoleRepository(self.session))
        self.service.ensure_built_in_roles()

    def test_many_accounts_get_the_same_roles_as_one_at_a_time(self):
        gone = Role(name="Gone", description="", is_active=False)
        self.session.add(gone)
        self.session.commit()
        admin = self.session.scalar(select(Role).where(Role.name == ADMIN_ROLE))
        people = [new_user(self.session, f"{n}@example.com") for n in ("admin", "plain", "lost")]
        self.session.add_all([
            UserRole(user_id=people[0].id, role_id=admin.id),
            UserRole(user_id=people[2].id, role_id=gone.id),
        ])
        self.session.commit()

        ids = [person.id for person in people]
        together = self.service.roles_of(ids)

        self.assertEqual(together, {i: self.service.role_of(i) for i in ids})
        self.assertEqual([together[i] for i in ids], [ADMIN_ROLE, USER_ROLE, None])


class PaginationTests(unittest.TestCase):
    def setUp(self):
        empty_database()
        init_db()
        self.session = SessionLocal()
        self.addCleanup(self.session.close)
        user = new_user(self.session, "pages@example.com")
        self.session.add_all([
            Transaction(
                user_id=user.id, description=f"row {day}", amount=Decimal(day),
                type=TransactionType.expense, category="Food",
                date_created=datetime(2026, 1, day, tzinfo=timezone.utc),
            )
            for day in range(1, 8)
        ])
        self.session.commit()
        self.pages = PaginationService(TransactionRepository(self.session))

    def page(self, **params):
        return self.pages.page(PageParams(**params), lambda rows: [r.description for r in rows])

    def test_a_page_past_the_end_becomes_the_last_page(self):
        result = self.page(page=99, page_size=3, sort_dir="asc")
        self.assertEqual((result.page, result.pages, result.total), (3, 3, 7))
        self.assertEqual(result.items, ["row 7"])

    def test_descending_without_a_column_orders_by_date(self):
        self.assertEqual(self.page(page_size=2, sort_dir="desc").items, ["row 7", "row 6"])

    def test_start_date_leaves_out_earlier_rows(self):
        self.assertEqual(self.page(date_from=date(2026, 1, 6), sort_dir="asc").items, ["row 6", "row 7"])

    def test_an_unknown_sort_column_is_refused(self):
        with self.assertRaises(BusinessRuleError):
            self.page(sort_by="hashed_password")


class ExpenseReportTests(unittest.TestCase):
    def test_one_row_per_expense_with_the_readers_date(self):
        expense = ExpenseResponse(
            id=1, user_id=1, user_name="Unit Test", user_email="unit@example.com",
            description="Lunch", category="Food", amount=Decimal("12.50"),
            date_created=datetime(2026, 1, 1, 23, 0, tzinfo=timezone.utc),
        )
        data = ListReportData("Admin", date(2026, 1, 2), timezone.utc, [expense], total=1)

        document = ListReportFactory.create(ListReportType.expenses, data).document()

        self.assertEqual(len(document.rows[0]), len(document.columns))
        self.assertEqual(document.rows[0][0], date(2026, 1, 1))
        self.assertEqual(document.rows[0][-1], Decimal("12.50"))


if __name__ == "__main__":
    unittest.main()
