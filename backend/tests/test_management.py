from contextlib import nullcontext

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Account, Login
from app.services import covers
from tests.test_api import API, SONG, sign_in

ADMIN = API + "/admin"
SONGS = ADMIN + "/songs"
USERS = ADMIN + "/users"
RELEASE = "00ad9ca0-651e-49c9-a6bb-7af7860d94ed"


def test_roles_and_revoke(client):
    assert client.get(USERS).status_code == 401
    sign_in(client)
    assert client.get(USERS).status_code == 403
    assert client.put(USERS + "/1/role", json={"admin": True}).status_code == 403
    assert client.get(ADMIN + "/covers?title=a&artist=b").status_code == 403
    assert client.put(SONGS + "/sakura", json=SONG).status_code == 403
    assert client.delete(SONGS + "/sakura").status_code == 403
    with Session(client.app.state.engine) as db:
        reader = db.scalar(select(Account.id).where(Account.username == "reader"))
        db.add(Login(digest="other", account_id=reader, expires=2000000000))
        db.commit()
    sign_in(client, "owner", True)
    users = client.get(USERS).json()
    assert users["total"] == 2
    assert set(users["users"][0]) == {
        "username", "email", "admin", "id", "nickname", "avatar_url", "disabled"
    }
    assert client.get(USERS + "?q=read").json()["total"] == 1
    assert client.get(USERS + "?q=%25").json()["total"] == 0
    me = users["users"][0]["id"]
    assert client.put(f"{USERS}/{me}/role", json={"admin": False}).status_code == 409
    for role in [True, False]:
        assert (
            client.put(f"{USERS}/{reader}/role", json={"admin": role}).status_code
            == 200
        )
        assert client.get(USERS + "?q=reader").json()["users"][0]["admin"] is role
        with Session(client.app.state.engine) as db:
            assert not db.scalar(select(Login).where(Login.account_id == reader))


def test_song_stale_save_and_withdrawal(client):
    sign_in(client, "owner", True)
    client.post(SONGS, json=SONG)
    url = SONGS + "/new-song"

    def current():
        return next(s for s in client.get(SONGS).json()["songs"] if s["id"] == "new-song")

    original = current()
    edit = SONG | {"artist": "新歌手", "published": True}
    assert client.put(url, json=edit).status_code == 409
    assert client.put(url, json=SONG | {"original": original, "title": "改名"}).is_success
    assert client.put(url, json=edit | {"original": original}).status_code == 409
    renamed = current()
    assert renamed["title"] == "改名" and renamed["artist"] == SONG["artist"]
    assert client.patch(url, json={"published": False}).is_success
    assert client.put(url, json=edit | {"original": renamed}).status_code == 409
    assert "new-song" not in client.get(API + "/catalog").text
    draft = current()
    assert client.put(url, json=SONG | {"original": draft, "title": "新草稿"}).is_success
    assert not current()["published"]
    assert client.put(url, json=edit | {"original": current()}).is_success
    assert current()["published"]


def test_song_edit_cover_delete(client):
    sign_in(client, "owner", True)
    assert client.post(SONGS, json=SONG).status_code == 201
    url = SONGS + "/new-song"
    assert client.put(url, json=SONG | {"release_id": "invalid"}).status_code == 422
    assert client.put(url, json=SONG | {"id": "another"}).status_code == 400
    updated = SONG | {"title": "改名", "release_id": RELEASE}
    original = next(s for s in client.get(SONGS).json()["songs"] if s["id"] == "new-song")
    assert client.put(url, json=updated | {"original": original}).status_code == 200
    assert client.get(API + "/catalog").json()["songs"][-1] == updated | {
        "demo": False, "pinned": False, "published": True, "position": 100, "cover_hash": None
    }
    assert client.delete(url).status_code == 200
    assert "new-song" not in client.get(API + "/catalog").text
    assert client.put(url, json=SONG).status_code == 404


def test_lookup_admin_only(client, monkeypatch):
    sign_in(client, "owner", True)
    covers.lookup.cache_clear()
    monkeypatch.setattr(covers, "_next_lookup", {})

    def get(url, **kwargs):
        assert url == "https://c.y.qq.com/soso/fcgi-bin/client_search_cp"
        if kwargs["params"]["w"] == "unavailable":
            raise httpx.ReadTimeout("timeout")
        assert kwargs["params"] == {"w": "test", "format": "json", "n": 3, "p": 1}
        item = {"songname": "Test", "singer": [{"name": "YOASOBI"}],
                "albummid": "000MkMni19ClKG", "albumname": "THE BOOK"}
        return httpx.Response(
            200,
            json={"code": 0, "data": {"song": {"list": [
                item, item, item | {"albummid": "../invalid"},
            ]}}},
            request=httpx.Request("GET", url),
        )

    monkeypatch.setattr(covers.httpx, "get", get)
    path = ADMIN + "/covers?source=qq&title="
    assert client.get(path + "%20").status_code == 400
    assert client.get(ADMIN + "/covers?title=test&source=musicbrainz").status_code == 422
    assert client.get(path + "test").json() == [
        {"id": "qq:000MkMni19ClKG", "source": "qq", "title": "Test", "artist": "YOASOBI",
         "album": "THE BOOK", "year": "", "image": API + "/admin/covers/qq/000MkMni19ClKG"}
    ]
    assert client.get(path + "test&artist=wrong").status_code == 200
    assert client.get(path + "test&artist=").status_code == 200
    assert client.get(path + "next").status_code == 429
    covers._next_lookup.clear()
    assert client.get(path + "unavailable").status_code == 503
    assert client.get(API + "/catalog").status_code == 200
    covers.lookup.cache_clear()


def test_cover_sources_match_title_independently(client, monkeypatch):
    sign_in(client, "owner", True)
    covers.lookup.cache_clear()
    monkeypatch.setattr(covers, "_next_lookup", {})
    picture = "http://p2.music.126.net/example==/123.jpg"
    track = {"name": "晴天", "ar": [{"name": "原唱"}],
             "al": {"name": "专辑", "picUrl": picture}}
    digest = "ab" * 16

    def get(url, *, params, **kwargs):
        if url == "https://music.163.com/api/cloudsearch/pc":
            assert params["s"] == "晴天" and params["limit"] == 3
            payload = {"code": 200, "result": {"songs": [
                track | {"name": "晴天 (Live)", "al": {"picUrl": picture.replace("123", "456")}},
                track | {"name": "无关歌曲", "al": {"picUrl": picture.replace("123", "789")}},
                track | {"al": {"picUrl": "https://example.org/123.jpg"}},
                track, track,
            ]}}
        elif url == "https://api.deezer.com/search":
            assert params["q"] == "晴天" and params["limit"] == 3
            payload = {"data": [{"title": "晴天", "artist": {"name": "另一位歌手"},
                                 "album": {"title": "单曲", "md5_image": digest}}]}
        else:
            raise httpx.ReadTimeout("timeout")
        return httpx.Response(200, json=payload, request=httpx.Request("GET", url))

    monkeypatch.setattr(covers.httpx, "get", get)
    path = ADMIN + "/covers?title=晴天&artist=翻唱者&source="
    assert client.get(path + "qq").status_code == 503
    domestic = client.get(path + "netease").json()
    assert [item["id"] for item in domestic] == ["netease:123", "netease:456"]
    assert domestic[0]["artist"] == "原唱"
    assert domestic[0]["image"] == "https://p2.music.126.net/example==/123.jpg?param=500y500"
    international = client.get(path + "deezer").json()
    assert international[0]["artist"] == "另一位歌手"
    assert international[0]["image"].startswith("https://cdn-images.dzcdn.net/images/cover/" + digest)
    assert client.get(ADMIN + "/covers?title=晴天").json() == [
        domestic[0], international[0], domestic[1],
    ]
    covers.lookup.cache_clear()


def test_all_covers_limit_and_deduplication(monkeypatch):
    def lookup(title, source):
        return [
            {"source": source, "title": title, "artist": "歌手", "album": album}
            for album in ("同一张", source + " 2", source + " 3")
        ]

    monkeypatch.setattr(covers, "lookup", lookup)
    assert [item["album"] for item in covers.search("晴天", "all")] == [
        "同一张", "qq 2", "netease 2",
    ]


def test_qq_image_admin_only(client, monkeypatch):
    mid = "000MkMni19ClKG"
    path = ADMIN + "/covers/qq/"
    assert client.get(path + mid).status_code == 403
    sign_in(client)
    assert client.get(path + mid).status_code == 403
    sign_in(client, "owner", True)
    assert client.get(path + "invalid").status_code == 422

    def stream(method, url, **kwargs):
        assert url == f"https://y.gtimg.cn/music/photo_new/T002R500x500M000{mid}.jpg"
        return nullcontext(httpx.Response(
            200, content=b"\xff\xd8\xfftest", request=httpx.Request(method, url)
        ))

    covers.qq_image.cache_clear()
    monkeypatch.setattr(covers.httpx, "stream", stream)
    response = client.get(path + mid)
    assert response.headers["content-type"] == "image/jpeg"
    assert response.content == b"\xff\xd8\xfftest"
    covers.qq_image.cache_clear()
