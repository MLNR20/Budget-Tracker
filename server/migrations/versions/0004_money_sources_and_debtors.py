"""card and bank on transactions, bank balances, debtors

Existing transactions are left unlinked and banks start at 0, so no balance changes on upgrade.

Revision ID: 0004
Revises: 0003
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0004'
down_revision: Union[str, Sequence[str], None] = '0003'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('debtors',
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('first_name', sa.String(length=50), nullable=False),
    sa.Column('last_name', sa.String(length=50), nullable=False),
    sa.Column('contact_no', sa.String(length=20), nullable=True),
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('date_created', sa.DateTime(timezone=True), nullable=False),
    sa.Column('date_updated', sa.DateTime(timezone=True), nullable=False),
    sa.Column('is_active', sa.Boolean(), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('debtors', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_debtors_user_id'), ['user_id'], unique=False)

    with op.batch_alter_table('banks', schema=None) as batch_op:
        batch_op.add_column(sa.Column('balance', sa.Numeric(precision=12, scale=2), server_default='0', nullable=False))

    with op.batch_alter_table('transactions', schema=None) as batch_op:
        batch_op.add_column(sa.Column('card_id', sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column('bank_id', sa.Integer(), nullable=True))
        batch_op.create_index(batch_op.f('ix_transactions_bank_id'), ['bank_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_transactions_card_id'), ['card_id'], unique=False)
        batch_op.create_foreign_key('fk_transactions_bank_id', 'banks', ['bank_id'], ['id'], ondelete='SET NULL')
        batch_op.create_foreign_key('fk_transactions_card_id', 'cards', ['card_id'], ['id'], ondelete='SET NULL')



def downgrade() -> None:
    with op.batch_alter_table('transactions', schema=None) as batch_op:
        batch_op.drop_constraint('fk_transactions_card_id', type_='foreignkey')
        batch_op.drop_constraint('fk_transactions_bank_id', type_='foreignkey')
        batch_op.drop_index(batch_op.f('ix_transactions_card_id'))
        batch_op.drop_index(batch_op.f('ix_transactions_bank_id'))
        batch_op.drop_column('bank_id')
        batch_op.drop_column('card_id')

    with op.batch_alter_table('banks', schema=None) as batch_op:
        batch_op.drop_column('balance')

    with op.batch_alter_table('debtors', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_debtors_user_id'))

    op.drop_table('debtors')
