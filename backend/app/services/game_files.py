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
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator, model_validator
from starlette.concurrency import run_in_threadpool
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Game, GameVersion

SINGLE = 50_000_000
TOTAL = 100_000_000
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
PACKAGE = ROOT / "game-build"
if not PACKAGE.is_dir():
    PACKAGE = ROOT.parent / "front/.encore"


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
        path = folder / str(i)
        exists = path.is_file()
        size = path.stat().st_size if exists else 0
        result.append({**item, "offset": size, "complete": exists and size == item["size"],
                       "prefix": checksum(path) if size and not item.get("sha256") else None})
    return result


def append_chunk(db, version_id, target, item, offset, chunk, length):
    # 传输时不占用连接。落盘前重新锁定版本，与取消、完成及另一端续传互斥。
    version = db.get(GameVersion, version_id, with_for_update=True)
    if not version or version.state != "uploading" or version.created < int(time()) - 86400:
        raise HTTPException(409, "上传已结束或已过期")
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
    if offset + length == item["size"] and item.get("sha256") and checksum(target) != item["sha256"]:
        target.unlink()
        raise HTTPException(422, "文件校验失败，请重新选择原文件续传")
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
        await run_in_threadpool(append_chunk, db, version_id, target, item, offset or 0, chunk, length)


def check_files(folder: Path, version: GameVersion):
    for index, item in enumerate(version.files):
        path = folder / str(index)
        if not path.is_file() or path.stat().st_size != item["size"]:
            raise HTTPException(409, "上传尚未完成，请重新上传")


def remove_versions(db: Session, storage: Path, versions: list[GameVersion]):
    # 调用方已锁定版本。删除成功提交后，才回收独占的文件目录。
    folders = []
    for version in versions:
        game = db.get(Game, version.game_id, with_for_update=True)
        if version.state not in {"uploading", "draft"} or game.published == version.id:
            raise HTTPException(409, "该版本不可删除，请刷新后重试")
        if not version.build_id:
            folders.append(storage / version.id)
        db.delete(version)
        remaining = db.scalar(select(GameVersion.id).where(GameVersion.game_id == game.id)
                              .limit(1).with_for_update())
        if not remaining:
            db.delete(game)
    db.commit()
    for folder in folders:
        if folder.is_dir():
            try:
                for file in folder.iterdir():
                    if file.is_file():
                        file.unlink(missing_ok=True)
                folder.rmdir()
            except OSError:
                logging.getLogger(__name__).exception("无法回收已删除版本的目录 %s", folder.name)


def discard_incomplete(db: Session, storage: Path):
    rows = db.scalars(select(GameVersion).where(
        GameVersion.state == "uploading",
        GameVersion.created < int(time()) - 86400,
    ).limit(20).with_for_update()).all()
    remove_versions(db, storage, list(rows))


def serve(request: Request, version: GameVersion, name: str, private: bool, prefix: str):
    if name == "hana-sdk.js":
        file = ROOT / "app/templates/hana-sdk.js"
    else:
        index = next((i for i, f in enumerate(version.files) if f["path"] == name), None)
        if index is None:
            raise HTTPException(404)
        file = PACKAGE / name if version.id == "encore-v1" else directory(request, version) / str(index)
    if not file.is_file():
        raise HTTPException(404, "游戏资源缺失")
    return FileResponse(file, media_type=TYPES[name.rsplit(".", 1)[-1].lower()], headers=game_headers(
        prefix, version.id == "encore-v1", private or name.lower().endswith(".html")
    ))


def game_headers(prefix: str, official=False, private=True):
    # Uploaded games have opaque origins. Limit each document to its own asset directory.
    policy = (
        "sandbox allow-scripts" + (" allow-same-origin allow-downloads" if official else "") +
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
