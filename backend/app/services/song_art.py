from app.models import Song
from app.schemas import SongWrite
from app.services.images import thumbnail
from app.services.uploads import Uploads


def apply_song(song: Song, data: SongWrite, uploads: Uploads) -> None:
    for key, value in data.model_dump(
        exclude={"id", "upload", "original"}, exclude_unset=True
    ).items():
        setattr(song, key, value)
    if data.upload is not None:
        song.release_id = None
        uploads.replace_image(song, thumbnail(data.upload))
    elif "upload" in data.model_fields_set or data.release_id:
        uploads.replace_image(song, None)
