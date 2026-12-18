from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Song
from app.schemas import Catalog


def catalog(db: Session, *, include_drafts: bool = False) -> Catalog:
    query = select(Song).order_by(Song.pinned.desc(), Song.position, Song.id)
    if not include_drafts:
        query = query.where(Song.published)
    return Catalog(songs=list(db.scalars(query)))


def move_song(db: Session, song_id: str, target_id: str, pinned: bool) -> None:
    """在同一置顶分组内移到目标所在位置，避免分页或筛选漏掉中间歌曲。"""
    rows = list(db.scalars(
        select(Song).where(Song.pinned == pinned)
        .order_by(Song.position, Song.id).with_for_update()
    ))
    indices = {song.id: index for index, song in enumerate(rows)}
    if song_id not in indices or target_id not in indices:
        raise HTTPException(409, "歌曲已删除或置顶状态已变化，请刷新后重试")
    start, end = indices[song_id], indices[target_id]
    if start == end:
        return
    if len(rows) > 1_000_000:
        raise HTTPException(409, "歌曲数量超过可用排序范围")

    # 沿用原排序值。相同值会被编号重新排序，只在移动区间及相邻冲突处错开。
    slots = [row.position for row in rows]
    rows.insert(end, rows.pop(start))
    first, last = sorted((start, end))
    for i in range(max(1, first), len(rows)):
        if i > last and slots[i] > slots[i - 1]:
            break
        slots[i] = max(slots[i], slots[i - 1] + 1)
    if slots[-1] > 999999:
        slots[-1] = 999999
        for i in range(len(rows) - 2, -1, -1):
            if slots[i] < slots[i + 1]:
                break
            slots[i] = slots[i + 1] - 1
    for song, position in zip(rows, slots):
        if song.position != position:
            song.position = position
    db.commit()
