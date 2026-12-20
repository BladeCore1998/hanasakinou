"""歌曲封面、头像和歌单导入文件共用私有桶，访问权限由 API 校验。"""
import hashlib

from fastapi import BackgroundTasks
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models import Account, GamePlayer, Song
from app.services.objects import ObjectStore, StorageError, avatar_key, song_cover_key


def read_image(objects: ObjectStore | None, key: str, legacy: bytes | None) -> bytes:
    # 迁移校验成功才清空旧字段。旧记录不依赖桶中存在同名对象。
    if legacy is not None:
        return legacy
    if objects is None:
        raise StorageError("缺少图片存储配置")
    return objects.read(key)


def discard_previous(engine, objects: ObjectStore, model, owner_id, digest: str):
    # 提交后可能已经换回原图。与更换图片、创建同编号歌曲的写入互斥。
    with Session(engine) as db:
        owner = db.get(model, owner_id, with_for_update=True)
        if model is Song:
            if not owner or owner.cover_hash != digest:
                objects.discard(song_cover_key(owner_id, digest))
        elif not owner or owner.avatar_hash != digest:
            objects.discard(avatar_key(owner_id, digest))


class Uploads:
    def __init__(self, db: Session, objects: ObjectStore | None, tasks: BackgroundTasks):
        self.db = db
        self.objects = objects
        self.tasks = tasks

    def replace_image(self, owner: Song | Account, image: bytes | None):
        digest = hashlib.sha256(image).hexdigest() if image is not None else None
        # 只有显式选择 local 的离线预览沿用原存储。RustFS 故障时禁止回落。
        local = image if self.objects is None else None
        if isinstance(owner, Song):
            previous = owner.cover_hash
            owner.cover_hash, owner.cover_data = digest, local
            key = song_cover_key
        else:
            previous = owner.avatar_hash
            if previous and previous != digest:
                # Permission covered the previous image only, including for admin resets.
                self.db.execute(update(GamePlayer).where(GamePlayer.account_id == owner.id)
                                .values(ranking_avatar=None))
            owner.avatar_hash, owner.avatar_data = digest, local
            key = avatar_key
        if self.objects is None:
            return
        if image is not None:
            # 新建歌曲先占用主键，避免编号冲突时写入无主对象。
            self.db.flush()
            self.objects.put(key(owner.id, digest), image, "image/webp")
        if previous and previous != digest:
            self.tasks.add_task(discard_previous, self.db.get_bind(), self.objects,
                                type(owner), owner.id, previous)

    def store_csv(self, content: str):
        if self.objects is not None:
            body = content.encode("utf-8")
            digest = hashlib.sha256(body).hexdigest()
            self.objects.put(f"songs/imports/{digest}.csv", body, "text/csv; charset=utf-8")
