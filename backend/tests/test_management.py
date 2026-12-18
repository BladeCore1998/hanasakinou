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
    assert set(users["users"][0]) == {"username", "email", "admin", "id"}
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


def test_song_edit_cover_delete(client):
    sign_in(client, "owner", True)
    assert client.post(SONGS, json=SONG).status_code == 201
    url = SONGS + "/new-song"
    assert client.put(url, json=SONG | {"release_id": "invalid"}).status_code == 422
    assert client.put(url, json=SONG | {"id": "another"}).status_code == 400
    updated = SONG | {"title": "改名", "release_id": RELEASE}
    assert client.put(url, json=updated).status_code == 200
    assert client.get(API + "/catalog").json()["songs"][-1] == updated | {
        "demo": False, "pinned": False, "published": True, "position": 100, "cover_hash": None
    }
    assert client.put(API + "/favorites/new-song").json()["favorites"] == ["new-song"]
    assert client.delete(url).status_code == 200
    assert client.get(API + "/me").json()["favorites"] == []
    assert client.put(url, json=SONG).status_code == 404


def test_lookup_admin_only(client, monkeypatch):
    sign_in(client, "owner", True)
    covers.lookup.cache_clear()
    monkeypatch.setattr(covers, "_next_lookup", 0)

    def get(url, **kwargs):
        assert url == "https://musicbrainz.org/ws/2/recording/"
        if "unavailable" in kwargs["params"]["query"]:
            raise httpx.ReadTimeout("timeout")
        item = {"id": RELEASE, "title": "THE BOOK", "date": "2024-01-01"}
        return httpx.Response(
            200,
            json={"recordings": [{"releases": [item, item]}]},
            request=httpx.Request("GET", url),
        )

    monkeypatch.setattr(covers.httpx, "get", get)
    path = ADMIN + "/covers?artist=YOASOBI&title="
    assert client.get(path + "test").json() == [
        {"id": RELEASE, "album": "THE BOOK", "year": "2024"}
    ]
    assert client.get(path + "test").status_code == 200
    assert client.get(path + "next").status_code == 429
    monkeypatch.setattr(covers, "_next_lookup", 0)
    assert client.get(path + "unavailable").status_code == 503
    assert client.get(API + "/catalog").status_code == 200
    covers.lookup.cache_clear()
