"""consumo de tokens por sala y objetivo, y límites en tokens"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = '0004'
down_revision = '0003'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('traces', sa.Column('goal_id', postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column('traces', sa.Column('room_id', postgresql.UUID(as_uuid=True), nullable=True))
    op.execute(
        "update traces t set goal_id = k.goal_id, room_id = coalesce(k.room_id, a.home_room_id) "
        "from traces s left join tasks k on k.id = s.task_id join agents a on a.id = s.agent_id where s.id = t.id"
    )
    op.create_index('ix_traces_goal_id', 'traces', ['goal_id'])
    op.create_index('ix_traces_company_created', 'traces', ['company_id', 'created_at'])
    for table in ('tasks', 'goals'):
        op.add_column(table, sa.Column('tokens_needed', sa.Integer(), server_default='0', nullable=False))
    op.create_table(
        'token_limits',
        sa.Column('company_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('scope', sa.String(length=10), nullable=False),
        sa.Column('scope_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('period', sa.String(length=10), nullable=False),
        sa.Column('max_tokens', sa.BigInteger(), nullable=False),
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('company_id', 'scope', 'scope_id', 'period'),
    )


def downgrade() -> None:
    op.drop_table('token_limits')
    for table in ('tasks', 'goals'):
        op.drop_column(table, 'tokens_needed')
    op.drop_index('ix_traces_company_created', 'traces')
    op.drop_index('ix_traces_goal_id', 'traces')
    op.drop_column('traces', 'room_id')
    op.drop_column('traces', 'goal_id')
