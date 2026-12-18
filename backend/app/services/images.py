import base64
from io import BytesIO

from fastapi import HTTPException
from PIL import Image, ImageOps


def thumbnail(encoded: str, size: int = 640) -> bytes:
    try:
        raw = base64.b64decode(encoded, validate=True)
        if len(raw) > 5 * 1024 * 1024:
            raise HTTPException(413, "图片不能超过 5 MB")
        with Image.open(BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]) as source:
            if source.width * source.height > 16_000_000 or getattr(
                source, "is_animated", False
            ):
                raise HTTPException(422, "请选择不超过 1600 万像素的静态图片")
            image = ImageOps.exif_transpose(source)
            image.thumbnail((size, size), Image.Resampling.LANCZOS)
            output = BytesIO()
            image.save(output, "WEBP", quality=88)
            return output.getvalue()
    except (ValueError, SyntaxError, OSError, Image.DecompressionBombError) as exc:
        raise HTTPException(422, "请上传有效的 JPG、PNG 或 WebP 图片") from exc
