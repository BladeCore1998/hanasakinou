import secrets
from datetime import date, time

from sqlalchemy import BigInteger, ForeignKey, Index, JSON, String, UniqueConstraint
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
    nickname: Mapped[str] = mapped_column(
        String(20), default=lambda: f"小花浓{secrets.randbelow(1_000_000):06d}", server_default="小花浓"
    )
    avatar_hash: Mapped[str | None] = mapped_column(String(64))
    avatar_data: Mapped[bytes | None] = mapped_column(MEDIUMBLOB, deferred=True)
    disabled: Mapped[bool] = mapped_column(server_default="0")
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
    """保留历史收藏表映射，避免迁移工具将其识别为待删除的表。"""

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


class Game(Base):
    __tablename__ = "games"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    author_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id"), index=True)
    published: Mapped[str | None] = mapped_column(String(32), unique=True)
    hide_request: Mapped[str | None] = mapped_column(String(200))
    last_version_number: Mapped[int] = mapped_column(server_default="0")
    play_count: Mapped[int] = mapped_column(BigInteger, server_default="0")


class GameLike(Base):
    __tablename__ = "game_likes"
    game_id: Mapped[str] = mapped_column(ForeignKey("games.id", ondelete="CASCADE"), primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True)


class SiteStats(Base):
    __tablename__ = "site_stats"
    id: Mapped[int] = mapped_column(primary_key=True)
    visits: Mapped[int] = mapped_column(BigInteger, server_default="0")


class DailyVisits(Base):
    __tablename__ = "daily_visits"
    day: Mapped[date] = mapped_column(primary_key=True)
    visits: Mapped[int] = mapped_column(BigInteger, server_default="0")


class GameNotice(Base):
    """仅映射 0009 的历史站内通知表，保留已有数据。新审核结果只发邮件。"""
    __tablename__ = "game_notices"
    id: Mapped[int] = mapped_column(primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(60))
    message: Mapped[str] = mapped_column(String(255))
    created: Mapped[int] = mapped_column(BigInteger)
    seen: Mapped[bool] = mapped_column(server_default="0")


class GameVersion(Base):
    __tablename__ = "game_versions"
    __table_args__ = (UniqueConstraint("game_id", "version_number", name="uq_game_version_number"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    game_id: Mapped[str] = mapped_column(ForeignKey("games.id"), index=True)
    version_number: Mapped[int]
    title: Mapped[str] = mapped_column(String(60))
    description: Mapped[str] = mapped_column(String(500))
    cover_hash: Mapped[str | None] = mapped_column(String(64))
    cover_data: Mapped[bytes | None] = mapped_column(MEDIUMBLOB, deferred=True)
    state: Mapped[str] = mapped_column(String(16), index=True)
    created: Mapped[int] = mapped_column(BigInteger)
    files: Mapped[list[dict]] = mapped_column(JSON, deferred=True)
    build_id: Mapped[str | None] = mapped_column(String(32))
    reason: Mapped[str] = mapped_column(String(200), default="")
    preview_key: Mapped[str | None] = mapped_column(String(32))
    preview_until: Mapped[int | None] = mapped_column(BigInteger)


class GameScore(Base):
    __tablename__ = "game_scores"
    __table_args__ = (Index("ix_game_best", "game_id", "kind", "value"),)
    game_id: Mapped[str] = mapped_column(ForeignKey("games.id"), primary_key=True)
    kind: Mapped[str] = mapped_column(String(8), primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True)
    value: Mapped[int]
    name: Mapped[str] = mapped_column(String(12))
    updated: Mapped[int] = mapped_column(BigInteger)


class GameAchievement(Base):
    __tablename__ = "game_achievements"
    game_id: Mapped[str] = mapped_column(ForeignKey("games.id", ondelete="CASCADE"), primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True)
    achievement_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    title: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(String(120))
    unlocked_at: Mapped[int | None] = mapped_column(BigInteger)
    progress: Mapped[int] = mapped_column(server_default="100")


class GamePlayer(Base):
    __tablename__ = "game_players"
    game_id: Mapped[str] = mapped_column(ForeignKey("games.id", ondelete="CASCADE"), primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True)
    cloud: Mapped[object | None] = mapped_column(JSON, deferred=True)
    revision: Mapped[int] = mapped_column(default=0)
    cloud_updated: Mapped[int | None] = mapped_column(BigInteger)
    stats: Mapped[dict[str, int]] = mapped_column(JSON, default=dict)
    played_ms: Mapped[int] = mapped_column(BigInteger, default=0)
    play_session: Mapped[str | None] = mapped_column(String(32))
    heartbeat_at: Mapped[int | None] = mapped_column(BigInteger)
    ranking_avatar: Mapped[str | None] = mapped_column(String(32), unique=True)
