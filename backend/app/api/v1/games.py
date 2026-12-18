"""Publication never grants authors a write capability on a live build."""
import hashlib
import json
import re
import secrets
from pathlib import Path
from time import time
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.access import DB, User, Admin
from app.models import Game, GameVersion as Version, GameScore, Account
from app.services import accounts, encore, game_files as files, mail
from app.services.images import thumbnail

router = APIRouter(prefix="/games")
assets = APIRouter()


def describe(game, version, nickname):
    cover = (f"/api/v1/games/versions/{version.id}/cover/{version.cover_hash}"
             if version.cover_hash else None)
    return dict(id=game.id, version=version.id, title=version.title, description=version.description,
                author_nickname=nickname, cover_url=cover,
                live=game.published == version.id, state=version.state, created=version.created,
                reason=version.reason, verified=game.id == "encore")


def details(db, game, version):
    nickname = db.scalar(select(Account.nickname).where(Account.id == game.author_id))
    return describe(game, version, nickname)


def listing(on):
    return (select(Game, Version, Account.nickname).join(Version, on)
            .outerjoin(Account, Game.author_id == Account.id))


def find(db, version_id, lock=False):
    version = db.get(Version, version_id, with_for_update=lock)
    if not version:
        raise HTTPException(404, "游戏版本不存在")
    game = db.get(Game, version.game_id, with_for_update=lock)
    return game, version


@router.get("")
def catalog(db: DB):
    rows = db.execute(listing(Game.published == Version.id)
                      .order_by((Game.id == "encore").desc(), Version.created.desc()))
    return [describe(*row) for row in rows]


@router.get("/versions")
def versions(db: DB, user: User, review: bool = False):
    if review and not user.admin:
        raise HTTPException(403, "需要管理员权限")
    statement = listing(Game.id == Version.game_id)
    if not review:
        statement = statement.where(Game.author_id == user.id)
    else:
        statement = statement.where(Version.state.in_(["pending", "approved"]))
    requested = (Game.published == Version.id) & Game.hide_request.is_not(None)
    rows = db.execute(statement.order_by(requested.desc(), (Version.state == "pending").desc(),
                                         Version.created.desc(), Version.id))
    return [dict(describe(game, version, name),
                 expired=version.state == "uploading" and version.created < int(time()) - 86400,
                 hide_request=game.hide_request if game.published == version.id else None)
            for game, version, name in rows]


def apply_details(version, data, previous=None):
    version.title = data.title.strip()
    version.description = data.description.strip()
    if "cover" not in data.model_fields_set:
        if previous is not None:
            version.cover_data = previous.cover_data
            version.cover_hash = previous.cover_hash
    elif data.cover is None:
        version.cover_data = version.cover_hash = None
    else:
        version.cover_data = thumbnail(data.cover, size=960)
        version.cover_hash = hashlib.sha256(version.cover_data).hexdigest()


@router.post("/versions", status_code=201)
def create_version(db: DB, user: User, data: files.Submission):
    previous = None
    if data.game_id:
        game = db.get(Game, data.game_id, with_for_update=True)
        if not game or game.author_id != user.id:
            raise HTTPException(403, "只能更新自己的游戏")
        if data.previous_version:
            previous = db.get(Version, data.previous_version)
            if not previous or previous.game_id != game.id or previous.state == "uploading":
                raise HTTPException(403, "只能沿用本游戏已上传的封面")
    else:
        game = Game(id=secrets.token_hex(16), author_id=user.id)
        db.add(game)
        db.flush()
    version = Version(id=secrets.token_hex(16), game_id=game.id, state="uploading", created=int(time()),
                      files=[f.model_dump() for f in data.files])
    apply_details(version, data, previous)
    db.add(version)
    db.commit()
    return describe(game, version, user.nickname)


@router.post("/versions/{version_id}/details")
def edit_details(db: DB, user: User, version_id: str, data: files.GameDetails):
    game, source = find(db, version_id, True)
    if game.author_id != user.id:
        raise HTTPException(403, "仅限作者操作")
    if source.state == "draft":
        version = source
        apply_details(version, data)
    elif source.state in {"approved", "rejected"}:
        # Keep the reviewed snapshot intact. Only the sealed file directory is shared.
        version = Version(id=secrets.token_hex(16), game_id=game.id, state="pending",
                          created=int(time()), files=source.files, build_id=source.build_id or source.id)
        apply_details(version, data, source)
        db.add(version)
    else:
        raise HTTPException(409, "当前版本不可编辑，请刷新版本状态")
    db.commit()
    return describe(game, version, user.nickname)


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
    slots = request.app.state.upload_slots
    if slots.locked():
        raise HTTPException(429, "当前上传较多，请稍后重试")
    async with slots:
        await files.store(request, db, version_id, target, item, offset)
    return {"uploaded": True}


@router.delete("/versions/{version_id}")
def remove(request: Request, db: DB, user: User, version_id: str, state: Literal["draft", "uploading"]):
    game, version = find(db, version_id, True)
    if game.author_id != user.id:
        raise HTTPException(403, "仅限作者操作")
    if version.state != state:
        raise HTTPException(409, "版本状态已变化，请刷新后重试")
    files.remove_versions(db, Path(request.app.state.settings.game_storage), [version])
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
        files.check_files(files.directory(request, version), version)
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
    db.commit()
    return describe(game, version, user.nickname)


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
        message = "投稿已退回"
    else:
        raise HTTPException(409, "请刷新版本状态")
    version.preview_key = None
    author = db.get(Account, game.author_id) if game.author_id is not None else None
    db.commit()
    if author and author.email:
        tasks.add_task(mail.send_review, request.app.state.settings, author.email, version.title, message, reason)
    return describe(game, version, author.nickname if author else None)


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
    return Response(version.cover_data, media_type="image/webp", headers={"X-Content-Type-Options": "nosniff"})


@router.get("/{game_id}/launch")
def launch_game(request: Request, db: DB, game_id: str):
    row = db.execute(listing(Game.published == Version.id).where(Game.id == game_id)).first()
    if not row:
        raise HTTPException(404, "作品未上线或已下架")
    return {"url": f"{game_origin(request, row[1].id)}/play/live/index.html", "game": describe(*row)}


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
    return {"url": f"{game_origin(request, version.id)}/play/{token}/index.html",
            "game": details(db, game, version)}


def game_origin(request, label):
    domain = request.app.state.settings.game_domain
    scheme = "http" if domain.startswith("localhost:") else "https"
    return f"{scheme}://{label}.{domain}"


@router.get("/local-preview")
def local_preview(request: Request, user: User):
    # A fresh origin per session, never shared with a hosted version or another author.
    return {"origin": game_origin(request, "local-" + secrets.token_hex(16)),
            "extensions": list(files.TYPES)}


@assets.get("/play/setup.html")
@assets.get("/play/preview-worker.js")
def preview_runtime(request: Request):
    domain = request.app.state.settings.game_domain
    if not re.fullmatch(r"local-[0-9a-f]{32}\." + re.escape(domain), request.headers["host"]):
        raise HTTPException(404)
    templates = files.ROOT / "app/templates"
    if request.url.path == "/play/setup.html":
        return FileResponse(templates / "local-preview.html", media_type="text/html", headers={
            "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; worker-src 'self'",
            "Cache-Control": "no-store",
        })
    config = dict(types=files.TYPES, headers=files.game_headers(),
                  sdk=(templates / "hana-sdk.js").read_text(encoding="utf-8"))
    script = (templates / "preview-worker.js").read_text(encoding="utf-8")
    return Response("const config = " + json.dumps(config) + ";\n" + script,
                    media_type="text/javascript", headers={"Cache-Control": "no-store"})


@assets.get("/play/{token}/{name:path}")
def asset(request: Request, db: DB, token: str, name: str):
    host = request.headers["host"]
    version_id = host.partition(".")[0]
    if host != version_id + "." + request.app.state.settings.game_domain:
        raise HTTPException(404)
    game, version = find(db, version_id)
    if token == "live":
        if game.published != version.id:
            raise HTTPException(404)
    elif not version.preview_key or version.preview_key != token or version.preview_until < time():
        raise HTTPException(404)
    result = files.serve(request, version, name, token != "live")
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
    if not game or game.id == "encore" or game.published != data.version:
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


@router.get("/{game_id}/rankings")
def rankings(db: DB, request: Request, game_id: str, kind: Kind = "score"):
    game = db.get(Game, game_id)
    if not game or not game.published:
        raise HTTPException(404, "游戏未发布")
    player = accounts.current(db, request)
    if game.id == "encore":
        return encore.rankings(db, player, kind)
    score = GameScore
    order = score.value.desc() if kind == "score" else score.value
    rows = db.scalars(select(score).where(score.game_id == game.id, score.kind == kind)
                      .order_by(order, score.updated, score.account_id).limit(50))
    entries, mine = [], None
    for rank, row in enumerate(rows, 1):
        entry = dict(rank=rank, name=row.name, value=row.value)
        entries.append(entry)
        if player and row.account_id == player.id:
            mine = entry
    if player and not mine:
        record = db.get(score, (game.id, kind, player.id))
        if record:
            mine = dict(rank=None, name=record.name, value=record.value)
    return {"entries": entries, "mine": mine}
