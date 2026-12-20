"""Opt-in public avatar per player and game. Existing players stay anonymous."""
import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"


def upgrade():
    op.add_column("game_players", sa.Column("ranking_avatar", sa.String(32), nullable=True))
    op.create_unique_constraint("uq_game_ranking_avatar", "game_players", ["ranking_avatar"])


def downgrade():
    op.drop_constraint("uq_game_ranking_avatar", "game_players", type_="unique")
    op.drop_column("game_players", "ranking_avatar")
