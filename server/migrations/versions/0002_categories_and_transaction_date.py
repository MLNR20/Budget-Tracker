"""categories and transaction date

Adds each user's category list, links transactions to it, and gives transactions their own date
(until now `date_created` stood for it). Existing rows are filled in.

Revision ID: 0002
Revises: 0001
"""
from datetime import datetime, timezone
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0002"
down_revision: Union[str, Sequence[str], None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# A copy, not an import: a revision must keep doing what it did when it was written.
DEFAULTS = ("Food", "Transport", "Bills", "Shopping", "Entertainment", "Salary", "Other")


def upgrade() -> None:
    op.create_table(
        "categories",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(length=50), nullable=False),
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("date_created", sa.DateTime(timezone=True), nullable=False),
        sa.Column("date_updated", sa.DateTime(timezone=True), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
    )
    op.create_index("ix_categories_user_id", "categories", ["user_id"])
    op.create_index(
        "uq_categories_user_name", "categories", ["user_id", sa.text("lower(name)")], unique=True
    )

    with op.batch_alter_table("transactions") as batch:
        batch.add_column(sa.Column("category_id", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("transaction_date", sa.DateTime(timezone=True), nullable=True))
        batch.create_foreign_key(
            "fk_transactions_category_id", "categories", ["category_id"], ["id"], ondelete="SET NULL"
        )
    op.create_index("ix_transactions_category_id", "transactions", ["category_id"])

    op.execute("UPDATE transactions SET transaction_date = date_created")
    with op.batch_alter_table("transactions") as batch:
        batch.alter_column("transaction_date", existing_type=sa.DateTime(timezone=True), nullable=False)

    _fill_categories()


def _fill_categories() -> None:
    """Give every user the usual categories plus any they already use, and link their rows."""
    connection = op.get_bind()
    categories = sa.table(
        "categories",
        sa.column("user_id", sa.Integer), sa.column("name", sa.String),
        sa.column("date_created", sa.DateTime(timezone=True)),
        sa.column("date_updated", sa.DateTime(timezone=True)), sa.column("is_active", sa.Boolean),
    )
    now = datetime.now(timezone.utc)
    for (user_id,) in connection.execute(sa.text("SELECT id FROM users")).all():
        used = connection.execute(sa.text(
            "SELECT category FROM transactions WHERE user_id = :u "
            "UNION SELECT category FROM recurring_transactions WHERE user_id = :u"
        ), {"u": user_id}).scalars().all()
        names: dict[str, str] = {}
        for name in [*DEFAULTS, *used]:
            names.setdefault(name.lower(), name)
        op.bulk_insert(categories, [
            {"user_id": user_id, "name": name, "date_created": now, "date_updated": now, "is_active": True}
            for name in names.values()
        ])
    connection.execute(sa.text(
        "UPDATE transactions SET category_id = (SELECT c.id FROM categories c "
        "WHERE c.user_id = transactions.user_id AND lower(c.name) = lower(transactions.category))"
    ))


def downgrade() -> None:
    op.drop_index("ix_transactions_category_id", table_name="transactions")
    with op.batch_alter_table("transactions") as batch:
        batch.drop_constraint("fk_transactions_category_id", type_="foreignkey")
        batch.drop_column("category_id")
        batch.drop_column("transaction_date")
    op.drop_table("categories")
