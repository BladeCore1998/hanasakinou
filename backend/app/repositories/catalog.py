from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Favorite, Song
from app.schemas import Catalog


def catalog(db: Session, *, include_drafts: bool = False) -> Catalog:
    query = select(Song).order_by(Song.pinned.desc(), Song.position, Song.id)
    if not include_drafts:
        query = query.where(Song.published)
    return Catalog(songs=list(db.scalars(query)))


def set_favorite(db: Session, account_id: int, song_id: str, selected: bool) -> None:
    key = (account_id, song_id)
    if not selected:
        db.execute(
            delete(Favorite).where(
                Favorite.account_id == account_id, Favorite.song_id == song_id
            )
        )
        db.commit()
        return
    if not db.scalar(select(Song.id).where(Song.id == song_id, Song.published)):
        raise HTTPException(404, "未找到歌曲")
    if db.get(Favorite, key):
        return
    db.add(Favorite(account_id=account_id, song_id=song_id))
    try:
        db.commit()
    except IntegrityError:
        # 两个标签页并发收藏时，唯一约束保证只有一条记录。
        db.rollback()
        if not db.get(Favorite, key):
            raise
