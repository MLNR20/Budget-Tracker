"""debtors get an email, a relative and a method of payment

Revision ID: 0006
Revises: 0005
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0006'
down_revision: Union[str, Sequence[str], None] = '0005'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('debtors', schema=None) as batch_op:
        batch_op.add_column(sa.Column('email', sa.String(length=255), nullable=True))
        batch_op.add_column(sa.Column('relative', sa.String(length=100), nullable=True))
        batch_op.add_column(sa.Column('payment_method', sa.Enum('cash', 'bank_transfer', 'e_wallet', 'other', name='paymentmethod', native_enum=False, length=20), nullable=True))



def downgrade() -> None:
    with op.batch_alter_table('debtors', schema=None) as batch_op:
        batch_op.drop_column('payment_method')
        batch_op.drop_column('relative')
        batch_op.drop_column('email')

