"""Author takedown requests and persistent review notifications."""
import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"


def upgrade():
    op.add_column("games", sa.Column("hide_request", sa.String(200)))
    op.create_table(
        "game_notices",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("account_id", sa.Integer, sa.ForeignKey("accounts.id", ondelete="CASCADE"),
                  index=True, nullable=False),
        sa.Column("title", sa.String(60), nullable=False),
        sa.Column("message", sa.String(255), nullable=False),
        sa.Column("created", sa.BigInteger, nullable=False),
        sa.Column("seen", sa.Boolean, nullable=False, server_default="0"),
    )


def downgrade():
    op.drop_table("game_notices")
    op.drop_column("games", "hide_request")
