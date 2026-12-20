"""Publication never grants authors a write capability on a live build."""
import hashlib
import json
import re
import secrets
from pathlib import Path
from time import time, time_ns
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.api.access import DB, User, Admin
from app.api.v1 import game_players
from app.models import Game, GameVersion as Version, GameLike, GamePlayer, GameScore, Account
from app.services import accounts, game_files as files, mail
from app.services.images import thumbnail
from app.services.objects import StorageError, cover_key

router = APIRouter(prefix="/games")
router.include_router(game_players.router)
assets = APIRouter()


def new_version_id():
    # created is exposed in seconds. Preserve creation order within a second.
    return f"{time_ns():016x}{secrets.token_hex(8)}"


def new_version(game, state, manifest):
    # Both creation paths hold the game row lock, including during allocation.
    game.last_version_number += 1
    return Version(id=new_version_id(), game_id=game.id, version_number=game.last_version_number,
                   state=state, created=int(time()), files=manifest)


def describe(game, version, nickname, like_count, liked):
    cover = (f"/api/v1/games/versions/{version.id}/cover/{version.cover_hash}"
             if version.cover_hash else None)
    return dict(id=game.id, version=version.id, version_number=version.version_number,
                title=version.title, description=version.description,
                author_nickname=nickname, cover_url=cover,
                play_count=game.play_count, like_count=like_count, liked=liked,
                live=game.published == version.id, state=version.state, created=version.created,
                reason=version.reason, verified=False)


LIKE_COUNT = (select(func.count(GameLike.account_id)).where(GameLike.game_id == Game.id)
              .scalar_subquery().label("like_count"))


def liked_by(viewer):
    if not viewer:
        return False
    return select(GameLike.game_id).where(
        GameLike.game_id == Game.id, GameLike.account_id == viewer.id
    ).exists()


def details(db, game, version, viewer):
    stats = (select(Account.nickname, LIKE_COUNT, liked_by(viewer))
             .join(Game, Game.author_id == Account.id).where(Game.id == game.id))
    return describe(game, version, *db.execute(stats).one())


def listing(on, viewer):
    return (select(Game, Version, Account.nickname, LIKE_COUNT, liked_by(viewer)).join(Version, on)
            .join(Account, Game.author_id == Account.id).where(Version.state != files.PURGING))


def find(db, version_id, lock=False):
    # Lock the game first so concurrent reviews cannot lock each other's versions.
    if lock:
        game_id = db.scalar(select(Version.game_id).where(Version.id == version_id))
        if not game_id:
            raise HTTPException(404, "游戏版本不存在")
        game = db.get(Game, game_id, with_for_update=True)
    version = db.get(Version, version_id, with_for_update=lock)
    if not version or version.state == files.PURGING:
        raise HTTPException(404, "游戏版本不存在")
    if not lock:
        game = db.get(Game, version.game_id)
    if not game or game.author_id is None:
        raise HTTPException(404, "游戏版本不存在")
    return game, version


Page = Annotated[int | None, Query(ge=1, le=1_000_000)]
PAGE_SIZE = 9


def game_list(db, statement, page, *, public=False, manage=False, popular=False):
    if page is not None:
        total = db.scalar(select(func.count()).select_from(statement.with_only_columns(Version.id).subquery()))
        page = min(page, max(1, (total + PAGE_SIZE - 1) // PAGE_SIZE))
        statement = statement.offset((page - 1) * PAGE_SIZE).limit(PAGE_SIZE)
    if not public:
        requested = (Game.published == Version.id) & Game.hide_request.is_not(None)
        statement = statement.order_by(requested.desc(), (Version.state == "pending").desc())
    elif popular:
        statement = statement.order_by(Game.play_count.desc(), LIKE_COUNT.desc())
    rows = db.execute(statement.order_by(Version.created.desc(), Version.id.desc()))
    items = []
    for game, version, name, like_count, liked in rows:
        item = describe(game, version, name, like_count, liked)
        if not public:
            item.update(expired=version.state == "uploading" and version.created < int(time()) - 86400,
                        hide_request=game.hide_request if game.published == version.id else None)
        items.append(item)
    if manage and items:
        # Load the retained approved alternatives for this page in one query.
        cards = {item["id"]: item for item in items}
        history = select(Version).where(
            Version.game_id.in_(cards.keys()), Version.state == "approved",
            Version.id.not_in([item["version"] for item in items]),
        ).order_by(Version.version_number.desc())
        for version in db.scalars(history):
            card = cards[version.game_id]
            card.setdefault("history", []).append(dict(
                version=version.id, version_number=version.version_number,
                title=version.title, created=version.created,
            ))
    # Preserve the array response for clients that do not request pagination.
    if page is None:
        return items
    return dict(items=items, total=total, page=page, size=PAGE_SIZE)


@router.get("")
def catalog(request: Request, db: DB, page: Page = None, sort: Literal["latest", "popular"] = "latest"):
    statement = listing(Game.published == Version.id, accounts.current(db, request))
    return game_list(db, statement, page, public=True, popular=sort == "popular")


@router.get("/versions")
def versions(db: DB, user: User, review: bool = False, manage: bool = False, page: Page = None):
    if (review or manage) and not user.admin:
        raise HTTPException(403, "需要管理员权限")
    statement = listing(Game.id == Version.game_id, user)
    if review:
        statement = statement.where(Version.state == "pending")
    elif manage:
        # Pick the live version (even after a rollback), or the newest approved
        # version of a delisted game, before counting and paginating.
        latest = (select(Version.game_id, func.max(Version.version_number).label("number"))
                  .where(Version.state == "approved").group_by(Version.game_id).subquery())
        statement = statement.join(latest, latest.c.game_id == Game.id).where(
            (Game.published == Version.id) |
            (Game.published.is_(None) & (Version.version_number == latest.c.number))
        )
    else:
        statement = statement.where(Game.author_id == user.id)
    return game_list(db, statement, page, manage=manage and not review)


def read_cover(objects, version):
    # 迁移时可保留旧服务使用的 BLOB。新服务优先读取已切换版本的对象。
    if objects and (all(item.get("rustfs") for item in version.files) or version.cover_data is None):
        try:
            return objects.read(cover_key(version.id, version.cover_hash))
        except StorageError:
            if version.cover_data is None:
                raise
    if version.cover_data is None:
        raise StorageError("缺少封面存储配置")
    return version.cover_data


def apply_details(objects, version, data, previous=None):
    version.title = data.title.strip()
    version.description = data.description.strip()
    if "cover" not in data.model_fields_set:
        if not previous or not previous.cover_hash:
            return
        image = read_cover(objects, previous)
    elif data.cover is None:
        version.cover_data = version.cover_hash = None
        return
    else:
        image = thumbnail(data.cover, size=960)
    version.cover_hash = hashlib.sha256(image).hexdigest()
    if objects:
        objects.put(cover_key(version.id, version.cover_hash), image, "image/webp")
        version.cover_data = None
    else:
        version.cover_data = image


@router.post("/versions", status_code=201)
def create_version(request: Request, db: DB, user: User, data: files.Submission):
    previous = None
    if data.game_id:
        game = db.get(Game, data.game_id, with_for_update=True)
        if not game or game.author_id != user.id:
            raise HTTPException(403, "只能更新自己的游戏")
        if data.previous_version:
            previous = db.get(Version, data.previous_version, with_for_update=True)
            if not previous or previous.game_id != game.id or previous.state in ("uploading", files.PURGING):
                raise HTTPException(403, "只能沿用本游戏已上传的封面")
    else:
        game = Game(id=secrets.token_hex(16), author_id=user.id, last_version_number=0)
        db.add(game)
        db.flush()
    version = new_version(game, "uploading", [f.model_dump() for f in data.files])
    apply_details(request.app.state.objects, version, data, previous)
    db.add(version)
    result = details(db, game, version, user)
    db.commit()
    return result


@router.post("/versions/{version_id}/details")
def edit_details(request: Request, db: DB, user: User, version_id: str, data: files.GameDetails):
    game, source = find(db, version_id, True)
    if game.author_id != user.id:
        raise HTTPException(403, "仅限作者操作")
    objects = request.app.state.objects
    old_cover = source.cover_hash
    if source.state == "draft":
        version = source
        apply_details(objects, version, data)
    elif source.state in {"approved", "rejected"}:
        # Keep the reviewed snapshot intact. Only the sealed file directory is shared.
        version = new_version(game, "pending", source.files)
        version.build_id = source.build_id or source.id
        apply_details(objects, version, data, source)
        db.add(version)
    else:
        raise HTTPException(409, "当前版本不可编辑，请刷新版本状态")
    result = details(db, game, version, user)
    db.commit()
    if objects and version is source and old_cover and old_cover != version.cover_hash:
        # 同一草稿可能在第一次提交后立即换回旧图。
        current = db.get(Version, version_id, with_for_update=True, populate_existing=True)
        if current and current.cover_hash != old_cover:
            objects.discard(cover_key(version_id, old_cover))
    return result


@router.get("/versions/{version_id}/progress")
def progress(request: Request, db: DB, user: User, version_id: str):
    game, version = find(db, version_id, True)
    if game.author_id != user.id:
        raise HTTPException(403, "仅限作者操作")
    if version.state != "uploading" or version.created < int(time()) - 86400:
        raise HTTPException(409, "上传已结束或已过期，请刷新后重试")
    return files.progress(files.directory(request, version), version)


@router.put("/versions/{version_id}/files/{index}")
async def upload(request: Request, db: DB, user: User, version_id: str, index: int,
                 offset: int | None = Query(None, ge=0, le=files.SINGLE)):
    game, version = find(db, version_id)
    if (game.author_id != user.id or version.state != "uploading"
            or version.created < int(time()) - 86400):
        raise HTTPException(403, "该版本不可写")
    if not 0 <= index < len(version.files):
        raise HTTPException(404)
    item = version.files[index]
    target = files.directory(request, version) / str(index)
    db.close()
    async with request.app.state.upload_slots.reserve():
        await files.store(request, db, version_id, target, item, offset)
    return {"uploaded": True}


@router.delete("/versions/{version_id}")
def remove(request: Request, db: DB, user: User, version_id: str,
           state: Literal["draft", "uploading", "pending", "approved", "rejected"]):
    game, version = find(db, version_id, True)
    if game.author_id != user.id:
        raise HTTPException(403, "仅限作者操作")
    if version.state != state:
        raise HTTPException(409, "版本状态已变化，请刷新后重试")
    files.remove_versions(db, Path(request.app.state.settings.game_storage), [version],
                          request.app.state.objects)
    return {"deleted": True}


class Reason(BaseModel):
    reason: str = Field(default="", max_length=200)


@router.post("/versions/{version_id}/author")
def author(request: Request, db: DB, user: User, version_id: str,
           action: Literal["finish", "submit", "withdraw", "request_hide", "cancel_hide"],
           data: Reason | None = None):
    game, version = find(db, version_id, True)
    if game.author_id != user.id:
        raise HTTPException(403, "仅限作者操作")
    if action == "finish" and version.state == "uploading":
        if version.created < int(time()) - 86400:
            raise HTTPException(409, "上传已过期，请重新投稿")
        files.check_files(files.directory(request, version), version, request.app.state.objects)
        version.state = "draft"
    elif action == "submit" and version.state == "draft":
        version.state = "pending"
    elif action == "withdraw" and version.state == "pending":
        version.state = "draft"
        version.preview_key = None
    elif action == "request_hide" and game.published == version.id and game.hide_request is None:
        game.hide_request = data.reason.strip() if data else ""
    elif action == "cancel_hide" and game.published == version.id and game.hide_request is not None:
        game.hide_request = None
    else:
        raise HTTPException(409, "请刷新版本状态")
    result = details(db, game, version, user)
    db.commit()
    return result


class Review(Reason):
    action: Literal["publish", "reject", "hide", "approve_hide", "deny_hide"]


@router.post("/versions/{version_id}/review")
def review(request: Request, tasks: BackgroundTasks, db: DB, admin: Admin, version_id: str, data: Review):
    game, version = find(db, version_id, True)
    reason = data.reason.strip()
    if data.action == "publish" and version.state in {"pending", "approved"} and game.published != version.id:
        if game.hide_request is not None:
            raise HTTPException(409, "请先处理此作品的下架申请")
        message = "审核通过，作品已上线" if version.state == "pending" else "作品已重新上线"
        game.published = version.id
        version.state = "approved"
    elif data.action in {"hide", "approve_hide"} and game.published == version.id:
        if data.action == "approve_hide" and game.hide_request is None:
            raise HTTPException(409, "下架申请已撤销，请刷新后重试")
        message = "下架申请已通过，作品已下架" if game.hide_request is not None else "管理员已下架作品"
        game.published = None
        game.hide_request = None
    elif data.action == "deny_hide" and game.published == version.id and game.hide_request is not None:
        message = "下架申请未通过，作品仍在线"
        game.hide_request = None
    elif data.action == "reject" and version.state == "pending":
        version.state = "rejected"
        version.reason = reason
        message = mail.REVIEW_REJECTED
    else:
        raise HTTPException(409, "请刷新版本状态")
    version.preview_key = None
    author = db.get(Account, game.author_id) if game.author_id is not None else None
    result = details(db, game, version, admin)
    files.trim_history(db, game)
    db.commit()
    tasks.add_task(files.reclaim, db.get_bind(), Path(request.app.state.settings.game_storage),
                   request.app.state.objects, game.id)
    if author and author.email:
        tasks.add_task(mail.send_review, request.app.state.settings, author.email, version.title, message, reason)
    return result


def visible_version(request, db, version_id):
    game, version = find(db, version_id)
    if game.published != version.id:
        user = accounts.current(db, request)
        if (not user or not (user.admin or user.id == game.author_id)
                or version.state == "uploading"):
            raise HTTPException(404, "版本未发布")
    return game, version


@router.get("/versions/{version_id}/cover/{digest}")
def game_cover(request: Request, db: DB, version_id: str, digest: str):
    _, version = visible_version(request, db, version_id)
    if version.cover_hash != digest:
        raise HTTPException(404)
    return Response(read_cover(request.app.state.objects, version), media_type="image/webp",
                    headers={"X-Content-Type-Options": "nosniff"})


@router.get("/{game_id}/launch")
def launch_game(request: Request, db: DB, game_id: str):
    statement = listing(Game.published == Version.id, accounts.current(db, request))
    row = db.execute(statement.where(Game.id == game_id)).first()
    if not row:
        raise HTTPException(404, "作品未上线或已下架")
    return {"url": f"{play_base(request)}/{row[1].id}/live/index.html", "game": describe(*row)}


@router.get("/versions/{version_id}/launch")
def launch(request: Request, db: DB, version_id: str, latest: bool = False):
    if latest:
        game, version = find(db, version_id)
        if version.state == "approved":
            return launch_game(request, db, game.id)
    game, version = visible_version(request, db, version_id)
    token = "live"
    if game.published != version.id:
        if not version.preview_key or version.preview_until < time() + 60:
            version.preview_key = secrets.token_hex(16)
            version.preview_until = int(time()) + 3600
            db.commit()
        token = version.preview_key
    return {"url": f"{play_base(request)}/{version.id}/{token}/index.html",
            "game": details(db, game, version, accounts.current(db, request))}


def play_base(request):
    domain = request.app.state.settings.game_domain
    scheme = "http" if domain.startswith("localhost:") else "https"
    return f"{scheme}://{domain}/play"


@router.get("/local-preview")
def local_preview(request: Request, user: User):
    return {"base": f"{play_base(request)}/local/{secrets.token_hex(16)}",
            "extensions": list(files.TYPES)}


@assets.get("/play/local/{session}/index.html")
def preview_runtime(session: str):
    if not re.fullmatch(r"[0-9a-f]{32}", session):
        raise HTTPException(404)
    templates = files.ROOT / "app/templates"
    config = dict(types=files.TYPES, sdk=(templates / "hana-sdk.js").read_text(encoding="utf-8"))
    html = (templates / "local-preview.html").read_text(encoding="utf-8")
    return Response(html.replace("/*CONFIG*/", json.dumps(config)), media_type="text/html",
                    headers=files.game_headers("blob:"))


@assets.get("/play/{version_id}/{token}/{name:path}")
def asset(request: Request, db: DB, version_id: str, token: str, name: str):
    if not re.fullmatch(r"[0-9a-f]{32}", version_id):
        raise HTTPException(404)
    game, version = find(db, version_id)
    if token == "live":
        if game.published != version.id:
            raise HTTPException(404)
    elif not version.preview_key or version.preview_key != token or version.preview_until < time():
        raise HTTPException(404)
    prefix = f"{play_base(request)}/{version_id}/{token}/"
    if name == "index.html" and request.query_params.get("hana-loader") == "1":
        # Keep the original entry and Range responses intact. Only the player requests this shell.
        html = (files.ROOT / "app/templates/game-loader.html").read_text(encoding="utf-8")
        sizes = [(item["path"], item["size"]) for item in version.files]
        manifest = json.dumps(sizes, separators=(",", ":")).replace("<", "\\u003c")
        return Response(html.replace("/*FILES*/", manifest), media_type="text/html",
                        headers=files.game_headers(prefix))
    result = files.serve(request, version, name, token != "live", prefix)
    db.close()
    return result


Kind = Literal["score", "speed"]


class Score(BaseModel):
    version: str = Field(pattern="^[a-f0-9]{32}$")
    kind: Kind = "score"
    value: int = Field(strict=True, ge=1, le=2_147_483_647)
    nickname: str | None = Field(None, pattern=r"^[一-鿿a-zA-Z0-9_]{1,12}$")


@router.post("/{game_id}/scores")
def submit_score(db: DB, user: User, game_id: str, data: Score):
    game = db.get(Game, game_id)
    if not game or game.author_id is None or game.published != data.version:
        raise HTTPException(403, "仅已发布的社区版本可以直接报分")
    db.get(Account, user.id, with_for_update=True)
    best = db.get(GameScore, (game.id, data.kind, user.id), with_for_update=True)
    if not best:
        best = GameScore(game_id=game.id, kind=data.kind, account_id=user.id,
                         name=data.nickname or "小花浓" + secrets.token_hex(3))
        db.add(best)
    elif (best.value >= data.value if data.kind == "score" else best.value <= data.value):
        return {"best": best.value}
    best.value = data.value
    best.updated = int(time() * 1000)
    if data.nickname:
        best.name = data.nickname
    db.commit()
    return {"best": best.value}


def default_avatar(username):
    # Match defaultAvatar() in front/components/profile.tsx without returning the login name.
    index = 0
    for char in username:
        index = (index * 31 + ord(char)) % 4
    return "/xiaohuanong/" + ("hello", "wink", "music", "cheer")[index] + ".webp"


@router.get("/{game_id}/rankings")
def rankings(db: DB, request: Request, game_id: str, kind: Kind = "score"):
    game = db.get(Game, game_id)
    if not game or game.author_id is None or not game.published:
        raise HTTPException(404, "游戏未发布")
    player = accounts.current(db, request)
    score = GameScore
    order = score.value.desc() if kind == "score" else score.value
    query = (select(score, Account.username, GamePlayer.ranking_avatar)
             .join(Account, Account.id == score.account_id)
             .outerjoin(GamePlayer, (GamePlayer.account_id == score.account_id)
                        & (GamePlayer.game_id == score.game_id) & ~Account.disabled)
             .where(score.game_id == game.id, score.kind == kind))
    rows = db.execute(query.order_by(order, score.updated, score.account_id).limit(50))

    def entry(row, rank):
        avatar = (f"/api/v1/games/{game.id}/ranking-avatar/{row.ranking_avatar}"
                  if row.ranking_avatar else default_avatar(row.username))
        return dict(rank=rank, name=row.GameScore.name, value=row.GameScore.value, avatar=avatar)

    entries, mine = [], None
    for rank, row in enumerate(rows, 1):
        entries.append(entry(row, rank))
        if player and row.GameScore.account_id == player.id:
            mine = entries[-1]
    if player and not mine:
        record = db.execute(query.where(score.account_id == player.id)).one_or_none()
        if record:
            mine = entry(record, None)
    shared = player and db.scalar(select(GamePlayer.ranking_avatar).where(
        GamePlayer.game_id == game.id, GamePlayer.account_id == player.id))
    return {"entries": entries, "mine": mine, "avatarShared": bool(shared)}
