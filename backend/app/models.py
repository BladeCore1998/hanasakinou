from datetime import date, time

from sqlalchemy import BigInteger, ForeignKey, String, UniqueConstraint
from sqlalchemy.dialects.mysql import MEDIUMBLOB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Song(Base):
    __tablename__ = "songs"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    title: Mapped[str] = mapped_column(String(100))
    artist: Mapped[str] = mapped_column(String(100))
    language: Mapped[str] = mapped_column(String(20))
    cover: Mapped[int]
    release_id: Mapped[str | None] = mapped_column(String(36))
    position: Mapped[int] = mapped_column(default=100)
    pinned: Mapped[bool] = mapped_column(server_default="0")
    published: Mapped[bool] = mapped_column(server_default="1")
    cover_hash: Mapped[str | None] = mapped_column(String(64))
    cover_data: Mapped[bytes | None] = mapped_column(MEDIUMBLOB, deferred=True)
    demo: Mapped[bool] = mapped_column(default=False)


# 仅保留已部署的历史表映射，避免自动迁移误删数据。线上业务不读写此表。
class Stream(Base):
    __tablename__ = "streams"
    __table_args__ = (UniqueConstraint("date", "time", name="uq_stream_start"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    date: Mapped[date]
    time: Mapped[time]
    title: Mapped[str] = mapped_column(String(100))
    type: Mapped[str] = mapped_column(String(20))
    demo: Mapped[bool] = mapped_column(default=False)


class Account(Base):
    __tablename__ = "accounts"
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(32), unique=True)
    email: Mapped[str | None] = mapped_column(String(254), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    admin: Mapped[bool] = mapped_column(default=False)
    encore_name: Mapped[str | None] = mapped_column(String(12))
    encore_album: Mapped[int] = mapped_column(server_default="0")


class EncoreRound(Base):
    __tablename__ = "encore_rounds"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    started: Mapped[int] = mapped_column(BigInteger)
    version: Mapped[int]
    finished: Mapped[int | None] = mapped_column(BigInteger)
    score: Mapped[int | None]
    tier: Mapped[int | None]
    speed: Mapped[int | None]
    reached: Mapped[int | None] = mapped_column(BigInteger)
    prefix: Mapped[str | None] = mapped_column(String(64))
    receipt: Mapped[str | None] = mapped_column(String(64))


class Login(Base):
    __tablename__ = "logins"
    digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    account_id: Mapped[int] = mapped_column(
        ForeignKey("accounts.id", ondelete="CASCADE")
    )
    expires: Mapped[int] = mapped_column(index=True)


class Favorite(Base):
    __tablename__ = "favorites"
    account_id: Mapped[int] = mapped_column(
        ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True
    )
    song_id: Mapped[str] = mapped_column(
        ForeignKey("songs.id", ondelete="CASCADE"), primary_key=True
    )


class EmailCode(Base):
    __tablename__ = "email_codes"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    code_hash: Mapped[str] = mapped_column(String(255))
    sent_at: Mapped[int] = mapped_column(index=True)
    attempts: Mapped[int]
