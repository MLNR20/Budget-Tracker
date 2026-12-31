"""budget category limits

A monthly limit per category inside a budget, and which budget a transaction was taken from.

Revision ID: 0003
Revises: 0002
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0003"
down_revision: Union[str, Sequence[str], None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "budget_limits",
        sa.Column("budget_id", sa.Integer(), sa.ForeignKey("budgets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("category_id", sa.Integer(), sa.ForeignKey("categories.id", ondelete="CASCADE"), nullable=False),
        sa.Column("amount", sa.Numeric(12, 2), nullable=False),
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("date_created", sa.DateTime(timezone=True), nullable=False),
        sa.Column("date_updated", sa.DateTime(timezone=True), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.UniqueConstraint("budget_id", "category_id", name="uq_budget_limits_budget_category"),
    )
    op.create_index("ix_budget_limits_budget_id", "budget_limits", ["budget_id"])
    op.create_index("ix_budget_limits_category_id", "budget_limits", ["category_id"])

    with op.batch_alter_table("transactions") as batch:
        batch.add_column(sa.Column("budget_id", sa.Integer(), nullable=True))
        batch.create_foreign_key(
            "fk_transactions_budget_id", "budgets", ["budget_id"], ["id"], ondelete="SET NULL"
        )
    op.create_index("ix_transactions_budget_id", "transactions", ["budget_id"])


def downgrade() -> None:
    op.drop_index("ix_transactions_budget_id", table_name="transactions")
    with op.batch_alter_table("transactions") as batch:
        batch.drop_constraint("fk_transactions_budget_id", type_="foreignkey")
        batch.drop_column("budget_id")
    op.drop_table("budget_limits")
