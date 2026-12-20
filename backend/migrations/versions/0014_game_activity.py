"""Keep likes and plays across releases and count public page views."""
import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"


def upgrade():
    op.add_column("games", sa.Column("play_count", sa.BigInteger, nullable=False, server_default="0"))
    op.create_table(
        "game_likes",
        sa.Column("game_id", sa.String(32), sa.ForeignKey("games.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("account_id", sa.Integer, sa.ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True),
    )
    stats = op.create_table(
        "site_stats",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("visits", sa.BigInteger, nullable=False, server_default="0"),
    )
    op.bulk_insert(stats, [{"id": 1, "visits": 0}])


def downgrade():
    op.drop_table("site_stats")
    op.drop_table("game_likes")
    op.drop_column("games", "play_count")
