"""Per-player cloud saves, counters, play time and achievement progress."""
import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"


def upgrade():
    op.create_table(
        "game_players",
        sa.Column("game_id", sa.String(32), sa.ForeignKey("games.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("account_id", sa.Integer, sa.ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("cloud", sa.JSON),
        sa.Column("revision", sa.Integer, nullable=False),
        sa.Column("cloud_updated", sa.BigInteger),
        sa.Column("stats", sa.JSON, nullable=False),
        sa.Column("played_ms", sa.BigInteger, nullable=False),
        sa.Column("play_session", sa.String(32)),
        sa.Column("heartbeat_at", sa.BigInteger),
    )
    op.add_column("game_achievements", sa.Column("progress", sa.Integer, nullable=False, server_default="100"))
    op.alter_column("game_achievements", "unlocked_at", existing_type=sa.BigInteger(), nullable=True)


def downgrade():
    op.execute("DELETE FROM game_achievements WHERE unlocked_at IS NULL")
    op.alter_column("game_achievements", "unlocked_at", existing_type=sa.BigInteger(), nullable=False)
    op.drop_column("game_achievements", "progress")
    op.drop_table("game_players")
