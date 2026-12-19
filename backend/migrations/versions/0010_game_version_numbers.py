"""Keep per-game version numbers stable across removals and rollbacks."""
import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"


def upgrade():
    op.add_column("games", sa.Column("last_version_number", sa.Integer, nullable=False, server_default="0"))
    op.add_column("game_versions", sa.Column("version_number", sa.Integer))
    op.execute("""
        UPDATE game_versions AS v
        JOIN (
            SELECT id, ROW_NUMBER() OVER (PARTITION BY game_id ORDER BY created, id) AS seq
            FROM game_versions
        ) AS numbered ON numbered.id = v.id
        SET v.version_number = numbered.seq
    """)
    op.execute("""
        UPDATE games AS g
        JOIN (
            SELECT game_id, MAX(version_number) AS last_number FROM game_versions GROUP BY game_id
        ) AS counts ON counts.game_id = g.id
        SET g.last_version_number = counts.last_number
    """)
    op.alter_column("game_versions", "version_number", existing_type=sa.Integer(), nullable=False)
    op.create_unique_constraint("uq_game_version_number", "game_versions", ["game_id", "version_number"])


def downgrade():
    op.drop_constraint("uq_game_version_number", "game_versions", type_="unique")
    op.drop_column("game_versions", "version_number")
    op.drop_column("games", "last_version_number")
