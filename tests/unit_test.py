"""Unit tests for the parts that are quicker to check without a running server.

    python -m unittest discover -s tests -p "unit_test.py"

They use their own throwaway SQLite file, never the database in server/.env.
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
from entities.bank import Bank
from entities.budget import Budget
from entities.card import Card
from entities.ids import new_id
from entities.category import DEFAULT_CATEGORIES
from entities.role import ADMIN_ROLE, USER_ROLE, Role
from entities.transaction import Transaction, TransactionType
from entities.user import User
from entities.user_role import UserRole
from migrations.baseline_schema import metadata as baseline
from repositories import (
    BankRepository,
    CardRepository,
    DebtRepository,
    DebtorRepository,
    BudgetLimitRepository,
    BudgetRepository,
    CategoryRepository,
    RoleRepository,
    TransactionRepository,
    UserRoleRepository,
)
from schemas.category import CategoryCreate, CategoryUpdate
from schemas.debt import DebtCreate, DebtUpdate
from schemas.debtor import DebtorCreate, DebtorUpdate
from schemas.transaction import TransactionCreate, TransactionUpdate
from schemas.expense import ExpenseResponse
from schemas.pagination import PageParams
from services.budget_limit_service import BudgetLimitService
from services.category_service import CategoryService
from services.debt_service import DebtService
from services.debtor_service import DebtorService
from services.funds_service import FundsService
from services.clock import local_today
from services.exceptions import BusinessRuleError, NotFoundError
from services.pagination import PaginationService
from services.reports.list_factory import ListReportFactory, ListReportType
from services.reports.listing import ListReportData
from services.role_service import RoleService
from services.transaction_service import TransactionService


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


def transaction_service(session, categories, limits) -> TransactionService:
    funds = FundsService(CardRepository(session), BankRepository(session))
    return TransactionService(TransactionRepository(session), categories, limits, funds)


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

    def test_old_transactions_get_a_date_and_a_category(self):
        command.upgrade(alembic_config(), "0001")
        stamp = "1, '2026-03-04 05:06:07', '2026-03-04 05:06:07'"
        with engine.begin() as connection:
            connection.execute(text(
                "INSERT INTO users (first_name, last_name, email, hashed_password, is_active, "
                f"date_created, date_updated) VALUES ('Old', 'Row', 'old@example.com', 'x', {stamp})"
            ))
            connection.execute(text(
                "INSERT INTO transactions (user_id, description, amount, type, category, is_active, "
                f"date_created, date_updated) VALUES (1, 'Dog food', 5, 'expense', 'Pets', {stamp})"
            ))

        init_db()

        with SessionLocal() as session:
            row = session.scalar(select(Transaction))
            self.assertEqual(row.transaction_date, row.date_created)
            categories = CategoryService(CategoryRepository(session))
            self.assertEqual(categories.get(row.category_id, row.user_id).name, "Pets")
            self.assertEqual(len(categories.options(row.user_id)), len(DEFAULT_CATEGORIES) + 1)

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
                transaction_date=datetime(2026, 1, day, tzinfo=timezone.utc),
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


class CategoryAndLimitTests(unittest.TestCase):
    def setUp(self):
        empty_database()
        init_db()
        self.session = SessionLocal()
        self.addCleanup(self.session.close)
        self.user = new_user(self.session, "limits@example.com").id
        self.categories = CategoryService(CategoryRepository(self.session))
        self.limits = BudgetLimitService(
            BudgetLimitRepository(self.session), BudgetRepository(self.session), self.categories
        )
        self.transactions = transaction_service(self.session, self.categories, self.limits)
        budget = Budget(user_id=self.user, name="Groceries", current_amount=Decimal("5000"))
        self.session.add(budget)
        self.session.commit()
        self.budget = budget.id
        self.food = self.categories.resolve(self.user, "food").id
        self.limits.set(self.budget, self.user, self.food, Decimal("1000"))

    def spend(self, amount, **more):
        data = {"description": "x", "amount": amount, "type": "expense", "category": "Food",
                "budget_id": self.budget, **more}
        return self.transactions.create(self.user, TransactionCreate(**data))

    def left(self):
        return self.limits.list(self.budget, self.user)[0].remaining

    def test_a_new_user_starts_with_the_usual_categories(self):
        names = [c.name for c in self.categories.options(self.user)]
        self.assertEqual(sorted(names), sorted(DEFAULT_CATEGORIES))

    def test_names_are_unique_and_a_rename_follows_the_transactions(self):
        with self.assertRaises(BusinessRuleError):
            self.categories.create(self.user, CategoryCreate(name="FOOD"))
        spent = self.spend("10")
        self.categories.update(self.food, self.user, CategoryUpdate(name="Meals"))
        self.session.refresh(spent)
        self.assertEqual((spent.category, spent.category_id), ("Meals", self.food))

    def test_someone_elses_category_is_not_found(self):
        other = new_user(self.session, "other@example.com").id
        with self.assertRaises(NotFoundError):
            self.categories.get(self.food, other)
        with self.assertRaises(NotFoundError):
            self.limits.list(self.budget, other)

    def test_an_expense_over_the_limit_is_refused_and_not_saved(self):
        self.spend("700")
        with self.assertRaises(BusinessRuleError) as refused:
            self.spend("300.01")
        self.assertIn("₱300.00 is left", refused.exception.message)
        self.assertEqual(refused.exception.field, "amount")
        self.spend("300")  # exactly the limit is allowed
        self.assertEqual(self.left(), Decimal("0.00"))

    def test_only_this_budget_category_and_month_count(self):
        self.spend("1000")
        self.spend("500", category="Bills")
        self.spend("500", budget_id=None)
        self.spend("500", transaction_date=local_today().replace(day=1) - timedelta(days=1))
        self.assertEqual(self.left(), Decimal("0.00"))

    def test_an_edit_is_checked_only_when_it_adds_spending(self):
        spent = self.spend("800")
        self.limits.set(self.budget, self.user, self.food, Decimal("500"))
        self.transactions.update(spent.id, self.user, TransactionUpdate(description="renamed"))
        self.transactions.update(spent.id, self.user, TransactionUpdate(amount="700"))
        with self.assertRaises(BusinessRuleError):
            self.transactions.update(spent.id, self.user, TransactionUpdate(amount="701"))
        self.transactions.update(spent.id, self.user, TransactionUpdate(budget_id=None, amount="900"))
        self.assertEqual(self.left(), Decimal("500.00"))

    def test_income_cannot_be_taken_from_a_budget(self):
        with self.assertRaises(BusinessRuleError):
            self.spend("5", type="income")

    def test_the_date_can_be_in_the_past_but_not_the_future(self):
        day = local_today() - timedelta(days=40)
        spent = self.spend("5", transaction_date=day, budget_id=None)
        self.assertEqual(spent.transaction_date.date(), day)
        with self.assertRaises(BusinessRuleError):
            self.spend("5", transaction_date=local_today() + timedelta(days=3))


class MoneySourceTests(unittest.TestCase):
    """Spending from a card, a bank and a budget."""

    def setUp(self):
        empty_database()
        init_db()
        self.session = SessionLocal()
        self.addCleanup(self.session.close)
        self.user = new_user(self.session, "money@example.com").id
        categories = CategoryService(CategoryRepository(self.session))
        limits = BudgetLimitService(
            BudgetLimitRepository(self.session), BudgetRepository(self.session), categories
        )
        self.transactions = transaction_service(self.session, categories, limits)
        self.bank = self.add(Bank(user_id=self.user, name="BDO", balance=Decimal("1000")))
        self.budget = self.add(
            Budget(user_id=self.user, name="Groceries", current_amount=Decimal("500"))
        )
        self.card = self.add(
            Card(
                user_id=self.user, budget_id=self.budget.id, bank_id=self.bank.id, name="Debit",
                amount=Decimal("500"), balance=Decimal("300"),
            )
        )

    def add(self, row):
        self.session.add(row)
        self.session.commit()
        return row

    def record(self, amount, **more):
        data = {"description": "x", "amount": amount, "type": "expense", "category": "Food", **more}
        return self.transactions.create(self.user, TransactionCreate(**data))

    def money(self):
        """(left on the card, in the bank, in the budget)"""
        self.session.expire_all()
        return self.card.available, self.bank.available, self.budget.left

    def test_a_card_expense_reduces_the_card_its_bank_and_its_budget(self):
        spent = self.record("100", card_id=self.card.id)
        self.assertEqual((spent.bank_id, spent.budget_id), (self.bank.id, self.budget.id))
        self.assertEqual(self.money(), (Decimal("200"), Decimal("900"), Decimal("400")))

    def test_a_bank_expense_reduces_only_the_bank_and_income_adds(self):
        self.record("100", bank_id=self.bank.id)
        self.record("50", type="income", card_id=self.card.id, category="Salary")
        self.assertEqual(self.money(), (Decimal("350"), Decimal("950"), Decimal("500")))

    def test_more_than_is_there_is_refused(self):
        with self.assertRaises(BusinessRuleError) as refused:
            self.record("300.01", card_id=self.card.id)
        self.assertIn("₱300.00 is available", refused.exception.message)
        self.record("300", card_id=self.card.id)  # all of it is allowed
        self.assertEqual(self.money()[0], Decimal("0"))

    def test_editing_and_deleting_give_the_money_back(self):
        spent = self.record("300", card_id=self.card.id)
        self.transactions.update(spent.id, self.user, TransactionUpdate(description="same money"))
        self.transactions.update(spent.id, self.user, TransactionUpdate(amount="100"))
        self.assertEqual(self.money(), (Decimal("200"), Decimal("900"), Decimal("400")))
        with self.assertRaises(BusinessRuleError):
            self.transactions.update(spent.id, self.user, TransactionUpdate(amount="301"))
        # Moved to the bank: the card gets its money back.
        self.transactions.update(
            spent.id, self.user, TransactionUpdate(card_id=None, bank_id=self.bank.id, budget_id=None)
        )
        self.assertEqual(self.money(), (Decimal("300"), Decimal("900"), Decimal("500")))
        self.transactions.delete(spent.id, self.user)
        self.assertEqual(self.money(), (Decimal("300"), Decimal("1000"), Decimal("500")))

    def test_a_card_keeps_its_own_budget_and_income_has_none(self):
        other = self.add(Budget(user_id=self.user, name="Other", current_amount=Decimal("1")))
        with self.assertRaises(BusinessRuleError):
            self.record("5", card_id=self.card.id, budget_id=other.id)
        spent = self.record("5", card_id=self.card.id)
        self.transactions.update(spent.id, self.user, TransactionUpdate(type="income"))
        self.assertIsNone(spent.budget_id)

    def test_someone_elses_card_or_bank_is_not_found(self):
        self.user = new_user(self.session, "thief@example.com").id
        for source in ({"card_id": self.card.id}, {"bank_id": self.bank.id}):
            with self.assertRaises(NotFoundError):
                self.record("1", **source)


class DebtorTests(unittest.TestCase):
    def setUp(self):
        empty_database()
        init_db()
        self.session = SessionLocal()
        self.addCleanup(self.session.close)
        self.user = new_user(self.session, "debtors@example.com").id
        self.debtors = DebtorService(DebtorRepository(self.session))

    def test_names_are_trimmed_and_the_number_can_be_cleared(self):
        debtor = self.debtors.create(
            self.user,
            DebtorCreate(first_name=" Ana ", last_name="Cruz", contact_no="+63 917 123 4567"),
        )
        self.assertEqual(debtor.first_name, "Ana")
        self.debtors.update(debtor.id, self.user, DebtorUpdate(contact_no=""))
        self.assertIsNone(debtor.contact_no)
        self.assertEqual(debtor.last_name, "Cruz")

    def test_the_optional_fields_are_saved_and_cleared(self):
        debtor = self.debtors.create(
            self.user,
            DebtorCreate(first_name="Ana", last_name="Cruz", email=" ana@example.com ",
                         relative="Ben (brother)", payment_method="e_wallet"),
        )
        self.assertEqual(
            (debtor.email, debtor.relative, debtor.payment_method.value),
            ("ana@example.com", "Ben (brother)", "e_wallet"),
        )
        self.debtors.update(
            debtor.id, self.user, DebtorUpdate(email="", relative=None, payment_method="")
        )
        self.assertEqual((debtor.email, debtor.relative, debtor.payment_method), (None, None, None))

    def test_bad_values_are_refused(self):
        for bad in (
            {"first_name": " ", "last_name": "Cruz"},
            {"first_name": "Ana", "last_name": "Cruz", "contact_no": "call me"},
            {"first_name": "Ana", "last_name": "Cruz", "contact_no": "-------"},
            {"first_name": "Ana", "last_name": "Cruz", "email": "not-an-email"},
            {"first_name": "Ana", "last_name": "Cruz", "payment_method": "cheque"},
        ):
            with self.assertRaises(ValueError):
                DebtorCreate(**bad)

    def test_someone_elses_debtor_is_not_found(self):
        debtor = self.debtors.create(self.user, DebtorCreate(first_name="Ana", last_name="Cruz"))
        with self.assertRaises(NotFoundError):
            self.debtors.get(debtor.id, new_user(self.session, "nosy@example.com").id)


class DebtTests(unittest.TestCase):
    def setUp(self):
        empty_database()
        init_db()
        self.session = SessionLocal()
        self.addCleanup(self.session.close)
        self.user = new_user(self.session, "lender@example.com").id
        self.debtors = DebtorService(DebtorRepository(self.session))
        self.debts = DebtService(DebtRepository(self.session), DebtorRepository(self.session))
        self.ana = self.debtors.create(self.user, DebtorCreate(first_name="Ana", last_name="Cruz")).id

    def lend(self, **more):
        data = {"debtor_id": self.ana, "amount": "500", "borrowed_date": local_today(),
                "description": "Tuition", **more}
        return self.debts.create(self.user, DebtCreate(**data))

    def test_a_debt_belongs_to_a_debtor_and_starts_unpaid(self):
        debt = self.lend()
        self.assertEqual((debt.debtor_name, debt.status.value), ("Ana Cruz", "unpaid"))
        self.debts.update(debt.id, self.user, DebtUpdate(status="paid"))
        self.assertEqual((debt.status.value, debt.amount), ("paid", Decimal("500")))
        page = self.debts.page(self.user, PageParams(search="ana cr", sort_by="debtor"))
        self.assertEqual(page.total, 1)

    def test_bad_values_are_refused(self):
        for bad in ({"amount": "0"}, {"description": "  "}, {"status": "forgiven"}):
            with self.assertRaises(ValueError):
                self.lend(**bad)
        with self.assertRaises(BusinessRuleError):
            self.lend(borrowed_date=local_today() + timedelta(days=3))

    def test_someone_elses_debtor_or_debt_is_not_found(self):
        debt = self.lend()
        other = new_user(self.session, "nosy@example.com").id
        with self.assertRaises(NotFoundError):
            self.debts.get(debt.id, other)
        self.user = other
        with self.assertRaises(NotFoundError):
            self.lend()

    def test_deleting_a_debtor_removes_their_debts(self):
        self.lend()
        self.debtors.delete(self.ana, self.user)
        self.assertEqual(self.debts.page(self.user, PageParams()).total, 0)


class IdTests(unittest.TestCase):
    def test_new_ids_are_guids_that_sort_in_the_order_they_were_made(self):
        ids = [new_id() for _ in range(10000)]
        self.assertEqual(ids, sorted(ids))
        self.assertEqual(len(set(ids)), len(ids))
        self.assertEqual({i.version for i in ids}, {7})
        self.assertIsInstance(ids[0], uuid.UUID)


class ExpenseReportTests(unittest.TestCase):
    def test_one_row_per_expense_with_the_readers_date(self):
        expense = ExpenseResponse(
            id=new_id(), user_id=new_id(), user_name="Unit Test", user_email="unit@example.com",
            description="Lunch", category="Food", amount=Decimal("12.50"),
            transaction_date=datetime(2026, 1, 1, 23, 0, tzinfo=timezone.utc),
        )
        data = ListReportData("Admin", date(2026, 1, 2), timezone.utc, [expense], total=1)

        document = ListReportFactory.create(ListReportType.expenses, data).document()

        self.assertEqual(len(document.rows[0]), len(document.columns))
        self.assertEqual(document.rows[0][0], date(2026, 1, 1))
        self.assertEqual(document.rows[0][-1], Decimal("12.50"))


if __name__ == "__main__":
    unittest.main()
