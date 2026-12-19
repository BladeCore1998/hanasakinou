"""逐张迁移 MySQL 中的旧封面和头像，校验成功后才能清空原字段。"""
import hashlib

from sqlalchemy import select
from sqlalchemy.orm import Session, undefer

from app.models import Account, Song
from app.services.objects import ObjectStore, StorageError, avatar_key, song_cover_key


def migrate_images(db: Session, objects: ObjectStore, *, apply: bool, keep_data: bool):
    for model, column, make_key in (
        (Song, Song.cover_data, song_cover_key),
        (Account, Account.avatar_data, avatar_key),
    ):
        ids = db.scalars(select(model.id).where(column.is_not(None)).order_by(model.id)).all()
        db.rollback()
        print(f"{column} 待迁移 {len(ids)}，桶 {objects.bucket}", flush=True)
        for owner_id in ids:
            # 每次只加载一张图片。锁住当前行，避免覆盖并发换图或重置操作。
            with db.begin():
                query = select(model).where(model.id == owner_id).options(undefer(column))
                owner = db.scalar(query.with_for_update() if apply else query)
                if owner is None:
                    continue
                if isinstance(owner, Song):
                    image, digest = owner.cover_data, owner.cover_hash
                else:
                    image, digest = owner.avatar_data, owner.avatar_hash
                if image is None:
                    continue
                if hashlib.sha256(image).hexdigest() != digest:
                    raise StorageError(f"原图校验失败 {column} id={owner_id}")
                if apply:
                    key = make_key(owner_id, digest)
                    objects.create_once(key, image, "image/webp")
                    objects.verify(key, len(image), digest)
                    if not keep_data:
                        setattr(owner, column.key, None)
    if not apply:
        print("仅校验 MySQL 原图，未写入。使用 --apply 迁移并回读校验。")
    else:
        print("校验完成，已保留 MySQL 原图。" if keep_data else "迁移完成，已清空已校验的原图字段。")
