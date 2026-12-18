"""Versioned game covers and shared, immutable game files."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.mysql import MEDIUMBLOB

revision = "0008"
down_revision = "0007"


def upgrade():
    op.add_column("game_versions", sa.Column("cover_hash", sa.String(64)))
    op.add_column("game_versions", sa.Column("cover_data", MEDIUMBLOB()))
    op.add_column("game_versions", sa.Column("build_id", sa.String(32)))


def downgrade():
    op.drop_column("game_versions", "build_id")
    op.drop_column("game_versions", "cover_data")
    op.drop_column("game_versions", "cover_hash")
