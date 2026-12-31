"""The tables as they stood when migrations were introduced.

Revision ID: 0001
Revises:
"""

from alembic import op

from migrations.baseline_schema import metadata

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Tables that already exist are left alone, so a database made before Alembic can adopt it.
    metadata.create_all(op.get_bind())


def downgrade() -> None:
    metadata.drop_all(op.get_bind())
