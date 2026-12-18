import base64
import hashlib
from io import BytesIO

from fastapi import HTTPException
from PIL import Image, ImageOps

from app.models import Song
from app.schemas import SongWrite


def thumbnail(encoded: str) -> bytes:
    try:
        raw = base64.b64decode(encoded, validate=True)
        if len(raw) > 5 * 1024 * 1024:
            raise HTTPException(413, "封面不能超过 5 MB")
        with Image.open(BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]) as source:
            if source.width * source.height > 16_000_000 or getattr(
                source, "is_animated", False
            ):
                raise HTTPException(422, "请选择不超过 1600 万像素的静态图片")
            image = ImageOps.exif_transpose(source)
            image.thumbnail((640, 640), Image.Resampling.LANCZOS)
            output = BytesIO()
            image.save(output, "WEBP", quality=88)
            return output.getvalue()
    except (ValueError, SyntaxError, OSError, Image.DecompressionBombError) as exc:
        raise HTTPException(422, "请上传有效的 JPG、PNG 或 WebP 图片") from exc


def apply_song(song: Song, data: SongWrite) -> None:
    for key, value in data.model_dump(
        exclude={"id", "upload"}, exclude_unset=True
    ).items():
        setattr(song, key, value)
    if data.upload is not None:
        image = thumbnail(data.upload)
        song.cover_hash = hashlib.sha256(image).hexdigest()
        song.cover_data = image
        song.release_id = None
    elif "upload" in data.model_fields_set or data.release_id:
        song.cover_data = song.cover_hash = None
