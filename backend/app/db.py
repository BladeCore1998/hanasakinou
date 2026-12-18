from collections.abc import Iterator

from fastapi import Request
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session

from app.config import Settings


def build_engine(settings: Settings) -> Engine:
    return create_engine(
        settings.url,
        pool_pre_ping=True,
        pool_size=5,
        max_overflow=5,
        pool_timeout=2,
        pool_recycle=900,
        hide_parameters=True,
        connect_args={"connect_timeout": 60, "read_timeout": 60, "write_timeout": 60},
    )


def session(request: Request) -> Iterator[Session]:
    # 写入端点必须在发送响应前提交。异常退出时自动回滚并归还连接。
    with Session(request.app.state.engine, expire_on_commit=False) as db:
        yield db
