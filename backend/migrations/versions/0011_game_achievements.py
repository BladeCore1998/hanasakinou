"""Store each player's first unlock across releases of the same game."""
import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"


def upgrade():
    op.create_table(
        "game_achievements",
        sa.Column("game_id", sa.String(32), sa.ForeignKey("games.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("account_id", sa.Integer, sa.ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("achievement_id", sa.String(64), primary_key=True),
        sa.Column("title", sa.String(40), nullable=False),
        sa.Column("description", sa.String(120), nullable=False),
        sa.Column("unlocked_at", sa.BigInteger, nullable=False),
    )


def downgrade():
    op.drop_table("game_achievements")
