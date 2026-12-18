"""旧歌曲全部保持发布。自定义封面与歌曲一起保存和删除。"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.mysql import MEDIUMBLOB

revision = "0005"
down_revision = "0004"


def upgrade() -> None:
    op.add_column(
        "songs", sa.Column("pinned", sa.Boolean(), nullable=False, server_default="0")
    )
    op.add_column(
        "songs",
        sa.Column("published", sa.Boolean(), nullable=False, server_default="1"),
    )
    op.add_column("songs", sa.Column("cover_hash", sa.String(64)))
    op.add_column("songs", sa.Column("cover_data", MEDIUMBLOB()))


def downgrade() -> None:
    for key in ("cover_data", "cover_hash", "published", "pinned"):
        op.drop_column("songs", key)
