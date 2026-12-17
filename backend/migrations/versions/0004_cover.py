"""保留内置封面，允许管理员指定 MusicBrainz 发行版本。"""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"


def upgrade() -> None:
    op.add_column("songs", sa.Column("release_id", sa.String(36), nullable=True))


def downgrade() -> None:
    op.drop_column("songs", "release_id")
