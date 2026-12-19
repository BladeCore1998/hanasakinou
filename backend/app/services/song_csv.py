import csv
from io import StringIO

from fastapi import HTTPException
from pydantic import Field, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Song
from app.repositories.catalog import catalog
from app.schemas import Payload, SongIn, new_song_id
from app.services.uploads import Uploads

COLUMNS = {
    "id": "歌曲编号",
    "title": "标题",
    "artist": "歌手",
    "language": "语言",
    "position": "排序",
    "pinned": "置顶",
    "published": "状态",
    "cover": "备用插画",
    "release_id": "发行编号",
}
REQUIRED = {"标题", "歌手", "语言"}


class ImportSongs(Payload):
    content: str = Field(max_length=1024 * 1024)
    overwrite: bool = False
    preview: bool = True


def escape(value: str) -> str:
    # Excel 打开 CSV 时避免把标题、歌手等解释为公式，回读时仅移除本规则的前缀。
    return "'" + value if value.startswith(("=", "+", "-", "@", "'")) else value


def unescape(value: str) -> str:
    return value[1:] if value.startswith(("'=", "'+", "'-", "'@", "''")) else value


def export_songs(db: Session, template: bool) -> str:
    output = StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(COLUMNS.values())
    if template:
        writer.writerow(
            ["", "示例歌名", "示例歌手", "中文", 100, "否", "草稿", 1, ""]
        )
    else:
        for song in catalog(db, include_drafts=True).songs:
            writer.writerow(
                [
                    escape(song.id),
                    escape(song.title),
                    escape(song.artist),
                    escape(song.language),
                    song.position,
                    "是" if song.pinned else "否",
                    "已发布" if song.published else "草稿",
                    song.cover,
                    song.release_id,
                ]
            )
    return output.getvalue()


def parse_songs(content: str) -> list[SongIn]:
    if len(content.encode("utf-8")) > 1024 * 1024:
        raise HTTPException(413, "文件超过 1 MB，请拆分后导入")
    reader = csv.DictReader(StringIO(content.lstrip("\ufeff"), newline=""), strict=True)
    songs = []
    seen = set()
    try:
        headers = reader.fieldnames or []
        if (
            not REQUIRED.issubset(headers)
            or len(headers) != len(set(headers))
            or set(headers).difference(COLUMNS.values())
        ):
            raise HTTPException(
                422, "请使用模板表头，至少包含标题、歌手、语言"
            )
        for row in reader:
            line = reader.line_num
            if None in row or None in row.values():
                raise HTTPException(422, f"第 {line} 行列数与表头不一致")
            values = {
                key: unescape(row[label].strip())
                for key, label in COLUMNS.items()
                if label in row and row[label].strip()
            }
            if not values:
                continue
            for key, mapping in (
                ("pinned", {"是": True, "否": False, "1": True, "0": False}),
                ("published", {"已发布": True, "发布": True, "草稿": False}),
            ):
                if key in values:
                    if values[key] not in mapping:
                        raise HTTPException(
                            422,
                            f"第 {line} 行「{COLUMNS[key]}」请填写{'、'.join(mapping)}",
                        )
                    values[key] = mapping[values[key]]
            if "id" not in values:
                values["id"] = new_song_id()
            values.setdefault("cover", 1)
            values.setdefault("published", False)
            try:
                song = SongIn.model_validate(values)
            except ValidationError as exc:
                fields = "、".join(COLUMNS[e["loc"][0]] for e in exc.errors())
                raise HTTPException(422, f"第 {line} 行请检查{fields}") from exc
            if song.id in seen:
                raise HTTPException(422, f"第 {line} 行歌曲编号重复")
            if len(songs) >= 1000:
                raise HTTPException(422, "每次最多导入 1000 首")
            seen.add(song.id)
            songs.append(song)
    except csv.Error as exc:
        raise HTTPException(422, f"第 {reader.line_num} 行附近 CSV 格式有误") from exc
    if not songs:
        raise HTTPException(422, "文件中没有歌曲")
    return songs


def import_songs(db: Session, data: ImportSongs, uploads: Uploads) -> dict[str, int]:
    rows = parse_songs(data.content)
    query = select(Song).where(Song.id.in_([row.id for row in rows]))
    if not data.preview:
        query = query.with_for_update()
    existing = {s.id: s for s in db.scalars(query)}
    result = {
        "created": len(rows) - len(existing),
        "updated": len(existing),
        "published": sum(s.published for s in rows),
    }
    if data.preview:
        return result
    if existing and not data.overwrite:
        raise HTTPException(409, "存在相同编号，请先确认是否覆盖")
    for row in rows:
        if row.id not in existing:
            db.add(Song(**row.model_dump()))
        else:
            song = existing[row.id]
            for key, value in row.model_dump(exclude={"id"}).items():
                setattr(song, key, value)
            if row.release_id:
                uploads.replace_image(song, None)
    db.flush()
    uploads.store_csv(data.content)
    db.commit()
    return result
