from time import monotonic, sleep

from alembic import context
from sqlalchemy import Connection, Engine
from sqlalchemy.exc import OperationalError

from app.config import Settings
from app.db import build_engine
from app.models import Base


def connect(engine: Engine) -> Connection:
    # MySQL 由独立的 Compose 项目启动。只重试建立连接，避免重复执行部分完成的 DDL。
    deadline = monotonic() + 120
    while True:
        try:
            return engine.connect()
        except OperationalError as exc:
            if (
                engine.dialect.name != "mysql"
                or exc.orig.args[0] not in (2003, 2006, 2013)
                or monotonic() >= deadline
            ):
                raise
            print("等待 MySQL 就绪…", flush=True)
            sleep(2)


def run():
    settings = Settings()
    if context.is_offline_mode():
        context.configure(
            url=settings.url, target_metadata=Base.metadata, literal_binds=True
        )
        with context.begin_transaction():
            context.run_migrations()
        return

    engine = build_engine(settings)
    try:
        with connect(engine) as connection:
            context.configure(connection=connection, target_metadata=Base.metadata)
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()


run()
