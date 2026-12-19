"""Copy legacy submissions, verify bytes, then switch manifests in one transaction."""
import hashlib
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session, undefer

from app.models import Game, GameVersion
from app.services.game_files import PURGING, checksum, media_type
from app.services.game_objects import GameObjects, StorageError, build_key, cover_key


def migrate(db: Session, storage: Path, objects: GameObjects, *, apply: bool, keep_cover_data: bool):
    active = (select(GameVersion).join(Game, GameVersion.game_id == Game.id)
              .where(Game.author_id.is_not(None), GameVersion.state != PURGING)
              .options(undefer(GameVersion.files)).order_by(GameVersion.id))
    statement = active.options(undefer(GameVersion.cover_data))

    original = {v.id: (v.state, v.build_id, v.files, v.cover_hash, v.cover_data)
                for v in db.scalars(statement)}
    # Release the DB connection before copying large objects.
    db.rollback()
    pending = {}
    manifests = {}

    def schedule(key, size, digest, source, content_type):
        if not digest or not re.fullmatch("[a-f0-9]{64}", digest):
            raise StorageError(f"缺少校验值 {key}")
        if key in pending:
            if pending[key][:2] != (size, digest):
                raise StorageError(f"共享文件清单校验冲突 {key}")
            if source is None:
                return
        pending[key] = size, digest, source, content_type

    for vid, (state, build_id, files, cover_hash, image) in original.items():
        build = build_id or vid
        if not all(re.fullmatch("[a-f0-9]{32}", value) for value in (vid, build)):
            raise StorageError(f"版本编号无效 {vid}")
        manifest = []
        for i, item in enumerate(files):
            key = build_key(build, i)
            path = storage / build / str(i)
            digest = item.get("sha256")
            source = None
            if not item.get("rustfs"):
                if not path.is_file() or path.stat().st_size != item["size"]:
                    if state == "uploading":
                        manifest.append(item)
                        continue
                    raise StorageError(f"原文件缺失或大小校验失败 {path}")
                actual = checksum(path)
                if digest and actual != digest:
                    raise StorageError(f"原文件校验失败 {path}")
                digest = actual
                source = path
            schedule(key, item["size"], digest, source, media_type(item["path"]))
            manifest.append(dict(item, sha256=digest, rustfs=True))
        manifests[vid] = manifest
        if image is not None and hashlib.sha256(image).hexdigest() != cover_hash:
            raise StorageError(f"封面校验失败 {vid}")
        if cover_hash:
            schedule(cover_key(vid, cover_hash), len(image) if image is not None else None,
                     cover_hash, image, "image/webp")

    print(f"版本 {len(original)}，独立对象 {len(pending)}，桶 {objects.bucket}", flush=True)
    if not apply:
        print("仅检查本地来源，未写入。使用 --apply 迁移并回读校验。")
        return

    def transfer(key):
        size, digest, source, content_type = pending[key]
        if isinstance(source, Path):
            with source.open("rb") as body:
                objects.create_once(key, body, content_type)
        elif source is not None:
            objects.create_once(key, source, content_type)
        objects.verify(key, size, digest)
        print(f"校验通过 {key}", flush=True)

    with ThreadPoolExecutor(max_workers=3) as workers:
        list(workers.map(transfer, pending))

    # A concurrent edit, upload or publication invalidates the entire snapshot.
    # Recheck the digest on MySQL to avoid transferring BLOBs while holding locks.
    locked = db.execute(
        active.add_columns(func.sha2(GameVersion.cover_data, 256))
        .with_for_update().execution_options(populate_existing=True)
    ).all()
    if len(locked) != len(original):
        raise StorageError("迁移期间版本发生变化，未切换，请重新运行")
    for version, current_hash in locked:
        previous = original.get(version.id)
        if (previous is None
                or (version.state, version.build_id, version.files, version.cover_hash) != previous[:4]
                or current_hash != (previous[3] if previous[4] is not None else None)):
            raise StorageError("迁移期间版本发生变化，未切换，请重新运行")
        version.files = manifests[version.id]
        if not keep_cover_data:
            version.cover_data = None
    db.commit()
    print("全部对象校验通过，已提交。原目录保留。")
