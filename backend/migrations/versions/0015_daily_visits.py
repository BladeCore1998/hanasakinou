"""Start daily aggregates without assigning older visits to made-up dates."""
import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"


def upgrade():
    op.create_table(
        "daily_visits",
        sa.Column("day", sa.Date, primary_key=True),
        sa.Column("visits", sa.BigInteger, nullable=False, server_default="0"),
    )


def downgrade():
    op.drop_table("daily_visits")
