"""账号资料与停用状态。新旧账号使用相同的随机昵称规则。"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.mysql import MEDIUMBLOB

revision = "0007"
down_revision = "0006"


def upgrade() -> None:
    op.add_column("accounts", sa.Column("nickname", sa.String(20), nullable=False, server_default="小花浓"))
    op.execute("UPDATE accounts SET nickname = CONCAT('小花浓', LPAD(FLOOR(RAND() * 1000000), 6, '0')) "
               "WHERE nickname = '小花浓'")
    op.add_column("accounts", sa.Column("avatar_hash", sa.String(64)))
    op.add_column("accounts", sa.Column("avatar_data", MEDIUMBLOB()))
    op.add_column("accounts", sa.Column("disabled", sa.Boolean(), nullable=False, server_default="0"))


def downgrade() -> None:
    for name in ("disabled", "avatar_data", "avatar_hash", "nickname"):
        op.drop_column("accounts", name)
