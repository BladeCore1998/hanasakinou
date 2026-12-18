import hashlib

from app.models import Song
from app.schemas import SongWrite
from app.services.images import thumbnail


def apply_song(song: Song, data: SongWrite) -> None:
    for key, value in data.model_dump(
        exclude={"id", "upload", "original"}, exclude_unset=True
    ).items():
        setattr(song, key, value)
    if data.upload is not None:
        image = thumbnail(data.upload)
        song.cover_hash = hashlib.sha256(image).hexdigest()
        song.cover_data = image
        song.release_id = None
    elif "upload" in data.model_fields_set or data.release_id:
        song.cover_data = song.cover_hash = None
