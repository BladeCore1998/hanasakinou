"""圣诞返场活动，公开昵称与登录名分开。"""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"


def upgrade() -> None:
    op.add_column("accounts", sa.Column("encore_name", sa.String(12)))
    op.add_column("accounts", sa.Column("encore_album", sa.Integer(), nullable=False, server_default="0"))
    op.create_table(
        "encore_rounds",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("account_id", sa.Integer(), sa.ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("started", sa.BigInteger(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("finished", sa.BigInteger()),
        sa.Column("score", sa.Integer()),
        sa.Column("tier", sa.Integer()),
        sa.Column("speed", sa.Integer()),
        sa.Column("reached", sa.BigInteger()),
        sa.Column("prefix", sa.String(64)),
        sa.Column("receipt", sa.String(64)),
    )
    op.create_index("ix_encore_rounds_account_id", "encore_rounds", ["account_id"])


def downgrade() -> None:
    op.drop_table("encore_rounds")
    op.drop_column("accounts", "encore_album")
    op.drop_column("accounts", "encore_name")
