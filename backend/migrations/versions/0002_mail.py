"""为邮箱账号和一次性验证增加存储，保留已有账号与收藏。"""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"


def upgrade() -> None:
    op.add_column("accounts", sa.Column("email", sa.String(254), nullable=True))
    op.create_index("ix_accounts_email", "accounts", ["email"], unique=True)
    op.create_table(
        "email_codes",
        sa.Column("key", sa.String(64), primary_key=True),
        sa.Column("code_hash", sa.String(255), nullable=False),
        sa.Column("sent_at", sa.Integer(), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
    )
    op.create_index("ix_email_codes_sent_at", "email_codes", ["sent_at"])


def downgrade() -> None:
    op.drop_table("email_codes")
    op.drop_index("ix_accounts_email", table_name="accounts")
    op.drop_column("accounts", "email")
