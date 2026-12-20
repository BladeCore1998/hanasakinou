"""Private data shared by the releases of one community game."""
import base64
import json
import secrets
from time import time
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import Field, JsonValue, StringConstraints, field_validator
from sqlalchemy import func, select, update

from app.api.access import DB, User
from app.models import Account, Game, GameAchievement, GameLike, GamePlayer
from app.schemas import Payload
from app.services.objects import avatar_key
from app.services.uploads import read_image

router = APIRouter()
ACHIEVEMENT_LIMIT = 100
Key = Annotated[str, Field(pattern="^[a-z0-9][a-z0-9_-]{0,63}$")]


class Versioned(Payload):
    version: str = Field(pattern="^[a-f0-9]{32}$")


def live_game(db, game_id, version, *, lock=False):
    query = select(Game).where(Game.id == game_id)
    game = db.scalar(query.with_for_update(read=True) if lock else query)
    if not game or game.author_id is None or not game.published or game.published != version:
        raise HTTPException(403, "请在当前已发布的游戏版本中使用此功能")
    return game


def lock_player(db, user, game_id, version):
    # Start a fresh snapshot after authentication. Lock the live version and
    # serialize this player's writes before reading any save, counter or unlock.
    account_id = user.id
    db.rollback()
    game = live_game(db, game_id, version, lock=True)
    player = db.get(Account, account_id, with_for_update=True)
    if not player or player.disabled:
        raise HTTPException(401, "请重新登录")
    return game, account_id


def writable_player(db, user, game_id, version):
    game, account_id = lock_player(db, user, game_id, version)
    row = db.get(GamePlayer, (game.id, account_id))
    if row is None:
        row = GamePlayer(game_id=game.id, account_id=account_id, revision=0, stats={}, played_ms=0)
        db.add(row)
    return row


class Like(Versioned):
    liked: bool = Field(strict=True)


@router.put("/{game_id}/like")
def set_like(db: DB, user: User, game_id: str, data: Like):
    game, account_id = lock_player(db, user, game_id, data.version)
    previous = db.get(GameLike, (game.id, account_id))
    if data.liked and previous is None:
        db.add(GameLike(game_id=game.id, account_id=account_id))
    elif not data.liked and previous is not None:
        db.delete(previous)
    count = db.scalar(select(func.count(GameLike.account_id)).where(GameLike.game_id == game.id))
    db.commit()
    return {"liked": data.liked, "like_count": count}


@router.post("/{game_id}/plays")
def record_play(db: DB, game_id: str, data: Versioned):
    result = db.execute(update(Game).where(
        Game.id == game_id, Game.author_id.is_not(None), Game.published == data.version,
    ).values(play_count=Game.play_count + 1))
    if result.rowcount != 1:
        raise HTTPException(403, "请在当前已发布的游戏版本中使用此功能")
    count = db.scalar(select(Game.play_count).where(Game.id == game_id))
    db.commit()
    return {"play_count": count}


class CloudSave(Versioned):
    revision: int = Field(strict=True, ge=0, le=2_147_483_647)
    value: JsonValue

    @field_validator("value")
    @classmethod
    def bounded_json(cls, value):
        encoded = json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
        if len(encoded) > 65536:
            raise HTTPException(413, "云存档不能超过 64 KiB")
        # Leave room below MySQL's JSON nesting limit.
        level = [value]
        for _ in range(32):
            level = [child for item in level if isinstance(item, (list, dict))
                     for child in (item.values() if isinstance(item, dict) else item)]
            if not level:
                return value
        raise ValueError("存档嵌套层数过多")


@router.get("/{game_id}/cloud")
def load_cloud(db: DB, user: User, game_id: str, version: str):
    game = live_game(db, game_id, version)
    row = db.get(GamePlayer, (game.id, user.id))
    if not row or not row.revision:
        return dict(value=None, revision=0, updatedAt=None)
    return dict(value=row.cloud, revision=row.revision, updatedAt=row.cloud_updated)


@router.put("/{game_id}/cloud")
def save_cloud(db: DB, user: User, game_id: str, data: CloudSave):
    row = writable_player(db, user, game_id, data.version)
    if row.revision != data.revision:
        raise HTTPException(409, "云存档已有更新，请重新读取后再保存")
    row.cloud = data.value
    row.revision += 1
    row.cloud_updated = int(time() * 1000)
    db.commit()
    return dict(revision=row.revision, updatedAt=row.cloud_updated)


@router.get("/{game_id}/profile")
def profile(db: DB, user: User, request: Request, game_id: str, version: str):
    live_game(db, game_id, version)
    nickname = user.nickname
    avatar = None
    if user.avatar_hash:
        key = avatar_key(user.id, user.avatar_hash)
        legacy = user.avatar_data
        db.close()
        image = read_image(request.app.state.objects, key, legacy)
        # The sandbox cannot load private API URLs. Do not expose account IDs.
        avatar = "data:image/webp;base64," + base64.b64encode(image).decode("ascii")
    return dict(nickname=nickname, avatar=avatar)


class RankingAvatar(Versioned):
    shared: bool = Field(strict=True)


@router.put("/{game_id}/ranking-avatar")
def share_ranking_avatar(db: DB, user: User, game_id: str, data: RankingAvatar):
    player = writable_player(db, user, game_id, data.version)
    if data.shared and not user.avatar_hash:
        raise HTTPException(409, "请先上传头像")
    player.ranking_avatar = (player.ranking_avatar or secrets.token_hex(16)) if data.shared else None
    db.commit()
    return {"shared": data.shared}


@router.get("/{game_id}/ranking-avatar/{token}")
def ranking_avatar(db: DB, request: Request, game_id: str, token: str):
    # Only an opaque, revocable per-game link is public. Keep account identifiers private.
    row = db.execute(
        select(Account.id, Account.avatar_hash, Account.avatar_data)
        .join(GamePlayer, GamePlayer.account_id == Account.id)
        .join(Game, Game.id == GamePlayer.game_id)
        .where(Game.id == game_id, Game.published.is_not(None), Game.author_id.is_not(None),
               GamePlayer.ranking_avatar == token, Account.avatar_hash.is_not(None), ~Account.disabled)
    ).one_or_none()
    if row is None:
        raise HTTPException(404, "未找到榜单头像")
    db.close()
    image = read_image(request.app.state.objects, avatar_key(row.id, row.avatar_hash), row.avatar_data)
    return Response(image, media_type="image/webp",
                    headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


@router.get("/{game_id}/stats")
def stats(db: DB, user: User, game_id: str, version: str):
    game = live_game(db, game_id, version)
    row = db.get(GamePlayer, (game.id, user.id))
    if not row:
        return dict(stats={}, seconds=0, cloudUpdatedAt=None)
    return dict(stats=row.stats, seconds=row.played_ms // 1000, cloudUpdatedAt=row.cloud_updated)


class StatIncrement(Versioned):
    key: Key
    value: int = Field(strict=True, ge=1, le=2_147_483_647)


@router.post("/{game_id}/stats")
def add_stat(db: DB, user: User, game_id: str, data: StatIncrement):
    row = writable_player(db, user, game_id, data.version)
    if data.key not in row.stats and len(row.stats) >= 64:
        raise HTTPException(409, "每款游戏最多记录 64 项个人统计")
    total = row.stats.get(data.key, 0) + data.value
    if total > 2**53 - 1:
        raise HTTPException(409, "统计值已超过安全整数范围")
    row.stats = {**row.stats, data.key: total}
    db.commit()
    return {"value": total}


class PlayPulse(Versioned):
    session: str = Field(pattern="^[a-f0-9]{32}$")
    action: Literal["start", "tick", "stop"]


@router.post("/{game_id}/play-time")
def play_time(db: DB, user: User, game_id: str, data: PlayPulse):
    row = writable_player(db, user, game_id, data.version)
    now = int(time() * 1000)
    # Only the active frame may settle an interval. Ignore stale tabs and gaps
    # longer than three heartbeats, e.g. after a device goes to sleep.
    idle = not row.play_session or row.heartbeat_at is None or now - row.heartbeat_at > 60_000
    if data.action == "start" or (data.action == "tick" and idle):
        row.play_session = data.session
    elif row.play_session != data.session:
        return {"seconds": row.played_ms // 1000}
    elif row.heartbeat_at is not None:
        elapsed = now - row.heartbeat_at
        if 0 < elapsed <= 60_000:
            row.played_ms += elapsed
    if data.action == "stop":
        row.play_session = None
    row.heartbeat_at = now
    db.commit()
    return {"seconds": row.played_ms // 1000}


class AchievementUnlock(Versioned):
    id: Key
    progress: int = Field(default=100, strict=True, ge=0, le=100)
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""


def achievement_entry(row: GameAchievement):
    entry = dict(id=row.achievement_id, title=row.title, description=row.description)
    if row.unlocked_at is None:
        return dict(entry, progress=row.progress)
    return dict(entry, unlockedAt=row.unlocked_at)


@router.get("/{game_id}/achievements")
def achievements(db: DB, user: User, game_id: str):
    game = db.get(Game, game_id)
    if not game or game.author_id is None or not game.published:
        raise HTTPException(404, "游戏未发布")
    rows = db.scalars(select(GameAchievement).where(
        GameAchievement.game_id == game.id, GameAchievement.account_id == user.id,
    ).order_by(GameAchievement.unlocked_at.desc(), GameAchievement.achievement_id))
    entries, pending = [], []
    for row in rows:
        target = pending if row.unlocked_at is None else entries
        target.append(achievement_entry(row))
    return {"entries": entries, "inProgress": pending} if pending else {"entries": entries}


@router.post("/{game_id}/achievements")
def unlock_achievement(db: DB, user: User, game_id: str, data: AchievementUnlock):
    game, account_id = lock_player(db, user, game_id, data.version)
    row = db.get(GameAchievement, (game.id, account_id, data.id))
    if row and row.progress >= data.progress:
        return {"newlyUnlocked": False, "achievement": achievement_entry(row)}
    if not row:
        count = db.scalar(select(func.count()).select_from(GameAchievement).where(
            GameAchievement.game_id == game.id, GameAchievement.account_id == account_id,
        ))
        if count >= ACHIEVEMENT_LIMIT:
            raise HTTPException(409, f"每个账号在这款游戏中最多记录 {ACHIEVEMENT_LIMIT} 项成就")
        row = GameAchievement(game_id=game.id, account_id=account_id, achievement_id=data.id,
                              title=data.title, description=data.description)
        db.add(row)
    elif data.title != data.id[:40]:
        row.title = data.title
        row.description = data.description or row.description
    row.progress = data.progress
    if data.progress == 100:
        row.unlocked_at = int(time() * 1000)
    db.commit()
    return {"newlyUnlocked": data.progress == 100, "achievement": achievement_entry(row)}
