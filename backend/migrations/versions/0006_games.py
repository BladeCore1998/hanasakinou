"""Game catalog, immutable builds and best community scores."""
from time import time

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"


def upgrade():
    games = op.create_table(
        "games",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("author_id", sa.Integer, sa.ForeignKey("accounts.id"), index=True),
        sa.Column("published", sa.String(32), unique=True),
    )
    versions = op.create_table(
        "game_versions",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("game_id", sa.String(32), sa.ForeignKey("games.id"), index=True, nullable=False),
        sa.Column("title", sa.String(60), nullable=False),
        sa.Column("description", sa.String(500), nullable=False),
        sa.Column("state", sa.String(16), index=True, nullable=False),
        sa.Column("created", sa.BigInteger, nullable=False),
        sa.Column("files", sa.JSON, nullable=False),
        sa.Column("reason", sa.String(200), nullable=False),
        sa.Column("preview_key", sa.String(32)),
        sa.Column("preview_until", sa.BigInteger),
    )
    op.create_table(
        "game_scores",
        sa.Column("game_id", sa.String(32), sa.ForeignKey("games.id"), primary_key=True),
        sa.Column("kind", sa.String(8), primary_key=True),
        sa.Column("account_id", sa.Integer, sa.ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("value", sa.Integer, nullable=False),
        sa.Column("name", sa.String(12), nullable=False),
        sa.Column("updated", sa.BigInteger, nullable=False),
    )
    op.create_index("ix_game_best", "game_scores", ["game_id", "kind", "value"])
    op.bulk_insert(games, [dict(id="encore", published="encore-v1")])
    op.bulk_insert(versions, [dict(
        id="encore-v1", game_id="encore", title="花咲浓的圣诞返场",
        description="拖一拖，松手落下。合成九阶挂饰，点亮返场舞台！",
        state="approved", created=int(time()), reason="",
        files=[{"path": name} for name in (
            "index.html", "game.js", "game.css", "ornaments.webp", "cloud.webp", "village.webp"
        )],
    )])


def downgrade():
    op.drop_table("game_scores")
    op.drop_table("game_versions")
    op.drop_table("games")
