import base64
from io import BytesIO

from alembic import command
from PIL import Image
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import Settings
from app.db import build_engine
from app.repositories.catalog import catalog
from tests.test_api import API, SONG, sign_in

SONGS = API + "/admin/songs"
PUBLIC = API + "/catalog"


def test_existing_songs_stay_public(database):
    command.upgrade(database, "0004")
    engine = build_engine(Settings())
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO songs (id, title, artist, language, cover, position, demo) "
                    "VALUES ('existing', '花', '春', '中文', 2, 7, 0)"
                )
            )
        command.upgrade(database, "head")
        with Session(engine) as db:
            (song,) = catalog(db).songs
            assert song.published and not song.pinned and song.position == 7
            assert song.cover == 2 and song.cover_hash is None
    finally:
        engine.dispose()


def test_publishing(client):
    assert client.get(SONGS).status_code == 401
    sign_in(client, "owner", True)
    image = BytesIO()
    Image.new("RGB", (890, 750), "#daccee").save(image, "PNG")
    draft = SONG | {"pinned": True, "published": False, "position": 40}
    assert client.post(SONGS, json=draft | {"upload": "invalid"}).status_code == 422
    upload = base64.b64encode(image.getvalue()).decode()
    assert client.post(SONGS, json=draft | {"upload": upload}).status_code == 201
    entry = client.get(SONGS).json()["songs"][0]
    assert entry["id"] == "new-song"
    cover = API + "/songs/new-song/cover/" + entry["cover_hash"]
    assert Image.open(BytesIO(client.get(cover).content)).size == (640, 539)
    assert "new-song" not in client.get(PUBLIC).text
    favorite = API + "/favorites/new-song"
    assert client.put(favorite).status_code == 404
    url = SONGS + "/new-song"
    assert client.patch(url, json={"published": True}).is_success
    assert client.get(PUBLIC).json()["songs"][0] == entry | {"published": True}
    assert client.put(favorite).is_success
    assert client.patch(url, json={"published": False}).is_success
    assert client.get(API + "/me").json()["favorites"] == []
    assert client.patch(url, json={"published": True, "pinned": False}).is_success
    assert client.get(API + "/me").json()["favorites"] == ["new-song"]
    assert client.get(PUBLIC).json()["songs"][-1]["id"] == "new-song"
    assert client.put(url, json=SONG | {"position": 0}).is_success
    assert client.get(PUBLIC).json()["songs"][0]["id"] == "new-song"
    assert client.get(cover).headers["content-type"] == "image/webp"
    assert client.patch(url, json={"published": False}).is_success
    sign_in(client)
    assert client.get(cover).status_code == 404
    assert client.get(SONGS).status_code == 403
    assert client.get(SONGS + "/export").status_code == 403
    assert client.post(SONGS + "/import", json={"content": ""}).status_code == 403
    assert client.patch(url, json={"published": True}).status_code == 403


def test_csv(client):
    sign_in(client, "owner", True)
    url = SONGS + "/import"
    assert client.post(url, json={"content": "花" * 350000}).status_code == 413
    content = (
        '\ufeff歌曲编号,标题,歌手,语言\r\na,"风,铃",花咲浓,中文\r\nb,=夏天,歌手,中文'
    )
    data = {"content": content, "preview": False}
    assert client.post(url, json={"content": content}).json() == {
        "created": 2,
        "updated": 0,
        "published": 0,
    }
    assert len(client.get(SONGS).json()["songs"]) == 4
    for bad in ["b,重复,歌手,中文", "x,,歌手,中文", "x,缺列"]:
        response = client.post(url, json=data | {"content": content + "\n" + bad})
        assert response.status_code == 422 and "4" in response.text
        assert len(client.get(SONGS).json()["songs"]) == 4
    assert client.post(url, json=data).is_success
    assert len(client.get(PUBLIC).json()["songs"]) == 4
    assert client.post(url, json=data).status_code == 409
    exported = client.get(SONGS + "/export").json()["content"]
    assert "'=夏天" in exported and '"风,铃"' in exported
    assert client.post(
        url,
        json={
            "content": exported.replace("草稿", "已发布"),
            "overwrite": True,
            "preview": False,
        },
    ).json() == {"updated": 6, "created": 0, "published": 6}
    rows = client.get(PUBLIC).json()["songs"]
    assert len(rows) == 6 and rows[-1]["title"] == "=夏天"
