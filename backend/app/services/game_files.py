"""Only generated version IDs and integer file slots reach the filesystem."""
import asyncio
from contextlib import asynccontextmanager
import hashlib
import logging
import shutil
from pathlib import Path
import re
from tempfile import TemporaryFile
from time import time

from fastapi import HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field, field_validator, model_validator
from starlette.concurrency import run_in_threadpool
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, undefer

from app.models import Game, GameScore, GameVersion
from app.services.objects import build_key, cover_key

SINGLE = 100_000_000
TOTAL = 500_000_000
TYPES = {
    "html": "text/html", "js": "text/javascript", "mjs": "text/javascript",
    "css": "text/css", "json": "application/json", "txt": "text/plain",
    "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif",
    "webp": "image/webp", "avif": "image/avif", "svg": "image/svg+xml",
    "woff": "font/woff", "woff2": "font/woff2", "ttf": "font/ttf", "otf": "font/otf",
    "wav": "audio/wav", "ogg": "audio/ogg", "mp3": "audio/mpeg", "m4a": "audio/mp4",
    "mp4": "video/mp4", "webm": "video/webm", "atlas": "text/plain",
}
ROOT = Path(__file__).resolve().parents[2]


class UploadSlots:
    def __init__(self, concurrency: int, wait_seconds: float):
        self.active = asyncio.Semaphore(concurrency)
        # 等待中的请求最多与写入数相同，给登录、浏览等接口留出容量。
        self.capacity = asyncio.Semaphore(2 * concurrency)
        self.wait_seconds = wait_seconds

    @asynccontextmanager
    async def reserve(self):
        if self.capacity.locked():
            raise self.busy()
        async with self.capacity:
            try:
                async with asyncio.timeout(self.wait_seconds):
                    await self.active.acquire()
            except TimeoutError:
                raise self.busy() from None
            try:
                yield
            finally:
                self.active.release()

    @staticmethod
    def busy():
        return HTTPException(429, "当前上传较多，请稍后重试", headers={"Retry-After": "1"})


class Asset(BaseModel):
    path: str = Field(min_length=1, max_length=180)
    size: int = Field(strict=True, ge=0, le=SINGLE)
    sha256: str | None = Field(None, pattern=r'^[0-9a-f]{64}$')

    @field_validator("path")
    @classmethod
    def valid_path(cls, name):
        if (re.search(r'[\\:?#%\x00-\x1f]', name) or name.lower() == "hana-sdk.js"
                or any(not part or part in {".", ".."} for part in name.split("/"))
                or name.rsplit(".", 1)[-1].lower() not in TYPES or "." not in name):
            raise ValueError("非法文件路径或类型")
        return name


class GameDetails(BaseModel):
    title: str = Field(min_length=1, max_length=60, pattern=r"\S")
    description: str = Field(default="", max_length=500)
    cover: str | None = Field(default=None, max_length=6990508)


class Submission(GameDetails):
    game_id: str | None = Field(None, pattern="^[0-9a-f]{32}$")
    previous_version: str | None = Field(None, pattern="^[0-9a-f]{32}$")
    files: list[Asset] = Field(min_length=1, max_length=200)

    @model_validator(mode="after")
    def limits(self):
        if len({f.path.casefold() for f in self.files}) != len(self.files):
            raise ValueError("重复文件")
        if not any(f.path == "index.html" and f.size for f in self.files):
            raise ValueError("缺少 index.html")
        if sum(f.size for f in self.files) > TOTAL:
            raise ValueError("游戏过大")
        return self


def directory(request: Request, version: GameVersion):
    return Path(request.app.state.settings.game_storage) / (version.build_id or version.id)


def checksum(path: Path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def progress(folder: Path, version: GameVersion):
    result = []
    for i, item in enumerate(version.files):
        if item.get("rustfs"):
            result.append(dict(path=item["path"], size=item["size"], sha256=item["sha256"],
                               offset=item["size"], complete=True, prefix=None))
            continue
        path = folder / str(i)
        exists = path.is_file()
        size = path.stat().st_size if exists else 0
        result.append({**item, "offset": size, "complete": exists and size == item["size"],
                       "prefix": checksum(path) if size and not item.get("sha256") else None})
    return result


def media_type(name):
    return TYPES[name.rsplit(".", 1)[-1].lower()]


def upload_complete(objects, version_id, index, path, item, digest):
    with path.open("rb") as body:
        objects.put(build_key(version_id, index), body, media_type(item["path"]))
    return dict(item, rustfs=True, sha256=digest)


def append_chunk(db, version_id, target, objects, offset, chunk, length):
    # 传输时不占用连接。落盘前重新锁定版本，与取消、完成及另一端续传互斥。
    version = db.get(GameVersion, version_id, with_for_update=True)
    if not version or version.state != "uploading" or version.created < int(time()) - 86400:
        raise HTTPException(409, "上传已结束或已过期")
    index = int(target.name)
    item = version.files[index]
    if item.get("rustfs"):
        raise HTTPException(409, "文件已上传")
    exists = target.is_file()
    written = target.stat().st_size if exists else 0
    if written != offset or (exists and written == item["size"]):
        raise HTTPException(409, "上传进度已变化，请重新续传")
    target.parent.mkdir(parents=True, exist_ok=True)
    chunk.seek(0)
    with target.open("ab") as output:
        try:
            shutil.copyfileobj(chunk, output)
            output.flush()
        except OSError:
            output.truncate(written)
            raise
    if offset + length < item["size"]:
        db.commit()
        return
    digest = checksum(target)
    if item.get("sha256") and digest != item["sha256"]:
        target.unlink()
        raise HTTPException(422, "文件校验失败，请重新选择原文件续传")
    if objects:
        try:
            manifest = version.files.copy()
            manifest[index] = upload_complete(objects, version_id, index, target, item, digest)
            version.files = manifest
            db.commit()
        except Exception:
            # 失败时恢复本次请求之前的断点，避免误报已完成。
            if not offset:
                target.unlink(missing_ok=True)
            else:
                with target.open("r+b") as output:
                    output.truncate(offset)
            raise
        target.unlink(missing_ok=True)
        return
    db.commit()


async def store(request: Request, db: Session, version_id: str, target: Path, item: dict, offset: int | None):
    raw = request.headers.get("content-length", "")
    length = int(raw) if raw.isascii() and raw.isdigit() and len(raw) <= 9 else -1
    if (length < 0 or (not length and item["size"]) or (offset is None and length != item["size"])
            or (offset or 0) + length > item["size"]):
        raise HTTPException(413, "文件大小与清单不符")
    with TemporaryFile() as chunk:
        received = 0
        async for part in request.stream():
            received += len(part)
            if received > length:
                raise HTTPException(413, "文件超限")
            await run_in_threadpool(chunk.write, part)
        if received != length:
            raise HTTPException(400, "上传不完整")
        await run_in_threadpool(append_chunk, db, version_id, target, request.app.state.objects,
                                offset or 0, chunk, length)


def check_files(folder: Path, version: GameVersion, objects):
    manifest = version.files.copy()
    for index, item in enumerate(version.files):
        if item.get("rustfs"):
            continue
        path = folder / str(index)
        if not path.is_file() or path.stat().st_size != item["size"]:
            raise HTTPException(409, "上传尚未完成，请重新上传")
        if objects:
            # 兼容升级前传完但尚未保存草稿的文件，以及落盘后中断的请求。
            digest = checksum(path)
            if item.get("sha256") and digest != item["sha256"]:
                raise HTTPException(422, "文件校验失败，请重新上传")
            manifest[index] = upload_complete(objects, version.id, index, path, item, digest)
    version.files = manifest


HISTORY_LIMIT = 3
REVIEWED = ("approved", "rejected")
PURGING = "purging"


def trim_history(db: Session, game: Game):
    """Called with the game locked, in the same transaction as the review."""
    history = select(GameVersion).where(
        GameVersion.game_id == game.id, GameVersion.state.in_(REVIEWED),
        GameVersion.id != game.published,
    ).order_by(GameVersion.created.desc(), GameVersion.id.desc())
    for row in db.scalars(history.offset(HISTORY_LIMIT).with_for_update()):
        row.state = PURGING
        row.preview_key = None
        row.preview_until = None


def reclaim(engine, storage: Path, objects, game_id: str):
    # The committed purging rows are a durable retry list. They are invisible to
    # readers and cannot be used as the source of a new build or cover.
    with Session(engine) as db:
        rows = db.scalars(select(GameVersion).options(undefer(GameVersion.files)).where(
            GameVersion.game_id == game_id, GameVersion.state == PURGING
        )).all()
        if not rows:
            return
        retained = set(db.scalars(select(func.coalesce(GameVersion.build_id, GameVersion.id)).where(
            GameVersion.game_id == game_id, GameVersion.state != PURGING
        )))
        keys, folders = set(), set()
        for row in rows:
            if row.cover_hash:
                keys.add(cover_key(row.id, row.cover_hash))
            build = row.build_id or row.id
            if build not in retained:
                folders.add(storage / build)
                keys.update(build_key(build, i) for i, item in enumerate(row.files)
                            if item.get("rustfs"))
        ids = [row.id for row in rows]

    # No DB locks or connections during network I/O. Retrying DELETE is safe.
    if objects:
        for key in sorted(keys):
            if not objects.discard(key):
                return
    elif any(key.startswith("games/builds/") for key in keys):
        logging.getLogger(__name__).error("缺少 RustFS 配置，保留清理任务 %s", game_id)
        return
    for folder in folders:
        try:
            if folder.is_dir():
                for file in folder.iterdir():
                    if file.is_file():
                        file.unlink(missing_ok=True)
                folder.rmdir()
        except FileNotFoundError:
            pass
        except OSError:
            logging.getLogger(__name__).exception("无法回收版本目录 %s", folder.name)
            return

    with Session(engine) as db, db.begin():
        game = db.get(Game, game_id, with_for_update=True)
        if game is None:
            return
        db.execute(delete(GameVersion).where(GameVersion.game_id == game_id,
                                            GameVersion.id.in_(ids), GameVersion.state == PURGING))
        if not db.scalar(select(GameVersion.id).where(GameVersion.game_id == game_id).limit(1)):
            db.execute(delete(GameScore).where(GameScore.game_id == game_id))
            db.delete(game)


def remove_versions(db: Session, storage: Path, versions: list[GameVersion], objects):
    game_ids = set()
    for version in versions:
        game = db.get(Game, version.game_id, with_for_update=True)
        if game.published == version.id:
            raise HTTPException(409, "已上线的版本请先申请下架，下架后即可删除")
        if version.state not in {"uploading", "draft", "pending", *REVIEWED}:
            raise HTTPException(409, "该版本不可删除，请刷新后重试")
        version.state = PURGING
        version.preview_key = None
        game_ids.add(game.id)
    db.commit()
    for game_id in game_ids:
        reclaim(db.get_bind(), storage, objects, game_id)
    db.expire_all()


def discard_incomplete(db: Session, storage: Path, objects):
    expired = select(GameVersion).where(
        GameVersion.state == "uploading",
        GameVersion.created < int(time()) - 86400,
    )
    # Same lock order as a review: game before versions. Recheck after locking.
    candidates = db.execute(expired.with_only_columns(GameVersion.game_id, GameVersion.id)
                            .limit(20)).all()
    if not candidates:
        db.commit()
        return
    for game_id in sorted({row.game_id for row in candidates}):
        db.get(Game, game_id, with_for_update=True)
    rows = db.scalars(expired.where(GameVersion.id.in_([row.id for row in candidates]))
                      .with_for_update()).all()
    remove_versions(db, storage, list(rows), objects)


def sweep_history(engine, storage: Path, objects):
    # Catch up pre-existing history and retry interrupted object deletions.
    with Session(engine) as db:
        beyond_limit = (select(GameVersion.game_id).join(Game, Game.id == GameVersion.game_id)
                        .where(Game.author_id.is_not(None), GameVersion.state.in_(REVIEWED),
                               Game.published.is_distinct_from(GameVersion.id))
                        .group_by(GameVersion.game_id).having(func.count() > HISTORY_LIMIT))
        ids = set(db.scalars(beyond_limit))
        ids.update(db.scalars(select(GameVersion.game_id).where(GameVersion.state == PURGING)))
    for game_id in sorted(ids):
        with Session(engine) as db, db.begin():
            game = db.get(Game, game_id, with_for_update=True)
            if game and game.author_id is not None:
                trim_history(db, game)
        reclaim(engine, storage, objects, game_id)


def stream_object(request, key, item, headers):
    if not request.app.state.objects:
        raise HTTPException(503, "游戏存储暂不可用")
    size = item["size"]
    options = {}
    headers["Accept-Ranges"] = "bytes"
    # S3 支持单段读取。多段或条件请求可返回整个对象。
    requested = request.headers.get("range", "")
    match = re.fullmatch(r"bytes=([0-9]{0,18})-([0-9]{0,18})", requested)
    if match and not request.headers.get("if-range"):
        left, right = match.groups()
        start = int(left) if left else max(0, size - int(right or 0))
        end = min(size - 1, int(right)) if left and right else size - 1
        if start > end:
            raise HTTPException(416, headers={"Content-Range": f"bytes */{size}"})
        options["Range"] = f"bytes={start}-{end}"
    data = request.app.state.objects.call("get_object", key, **options)
    headers["Content-Length"] = str(data["ContentLength"])
    if "ContentRange" in data:
        headers["Content-Range"] = data["ContentRange"]

    def chunks():
        try:
            yield from data["Body"].iter_chunks(128 * 1024)
        finally:
            data["Body"].close()

    return StreamingResponse(chunks(), status_code=206 if "ContentRange" in data else 200,
                             media_type=media_type(item["path"]), headers=headers)


def serve(request: Request, version: GameVersion, name: str, private: bool, prefix: str):
    headers = game_headers(prefix, private or name.lower().endswith(".html"))
    if name == "hana-sdk.js":
        file = ROOT / "app/templates/hana-sdk.js"
    else:
        index = next((i for i, f in enumerate(version.files) if f["path"] == name), None)
        if index is None:
            raise HTTPException(404)
        item = version.files[index]
        if item.get("rustfs"):
            key = build_key(version.build_id or version.id, index)
            return stream_object(request, key, item, headers)
        file = directory(request, version) / str(index)
    if not file.is_file():
        raise HTTPException(404, "游戏资源缺失")
    return FileResponse(file, media_type=media_type(name), headers=headers)


def game_headers(prefix: str, private=True):
    # Uploaded games have opaque origins. Limit each document to its own asset directory.
    policy = (
        "sandbox allow-scripts"
        f"; default-src 'none'; script-src {prefix} 'unsafe-inline'; style-src {prefix} 'unsafe-inline'; "
        f"img-src {prefix} data: blob:; media-src {prefix} data: blob:; font-src {prefix} data:; "
        f"connect-src {prefix}; worker-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'"
    )
    return {
        "Content-Security-Policy": policy,
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
        "Cache-Control": "no-store" if private else "public, max-age=3600",
    }
