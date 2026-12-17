import secrets
from concurrent.futures import ThreadPoolExecutor
from time import time

from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.main import create_app
from app.models import Login
from app.schemas import Credentials
from app.services.accounts import create_account

API = "/api/v1"
HEADERS = {"X-Hana-Client": "web"}
SONG = {
    "id": "new-song",
    "title": "冬日",
    "artist": "花咲浓Official",
    "language": "中文",
    "cover": 2,
}


def sign_in(client, name="reader", admin=False):
    password = secrets.token_urlsafe()
    creds = Credentials(username=name, password=password)
    with Session(client.app.state.engine) as db:
        create_account(db, creds, admin)
    response = client.post(
        API + "/login", json={"username": name, "password": password}
    )
    assert response.status_code == 200
    assert "httponly" in response.headers["set-cookie"].lower()
    client.headers["X-Hana-Account"] = name


def test_outage_and_recovery(database):
    with TestClient(create_app()) as c:
        assert c.get(API + "/health").status_code == 200
        for path in ["/ready", "/catalog"]:
            response = c.get(API + path)
            assert response.status_code == 503
            assert "mysql" not in response.text.lower()
            assert response.headers["X-Request-ID"]
        command.upgrade(database, "head")
        assert c.get(API + "/ready").status_code == 200
        assert c.get(API + "/catalog").json() == {"songs": []}
        command.downgrade(database, "base")
        assert c.get(API + "/ready").status_code == 503
        command.upgrade(database, "head")
        assert c.get(API + "/ready").status_code == 200


def test_demo_and_guest(client):
    catalog = client.get(API + "/catalog").json()
    assert set(catalog) == {"songs"}
    assert len(catalog["songs"]) == 4
    assert catalog["songs"][0]["id"] == "sakura"
    assert client.get(API + "/me").json()["username"] is None
    assert client.put(API + "/favorites/sakura").status_code == 401


def test_account_favorites_and_session(client):
    sign_in(client)
    assert client.put(API + "/favorites/missing").status_code == 404
    url = API + "/favorites/sakura"
    for _ in range(2):
        assert client.put(url).json()["favorites"] == ["sakura"]
    assert client.post(API + "/admin/songs", json=SONG).status_code == 403
    assert client.delete(url, headers={"X-Hana-Account": "other"}).status_code == 409
    for _ in range(2):
        assert client.delete(url).json()["favorites"] == []
    assert client.post(API + "/logout").status_code == 200
    assert client.put(url).status_code == 401
    with Session(client.app.state.engine) as db:
        assert db.scalar(select(Login)) is None


def test_expiry(client):
    sign_in(client)
    with Session(client.app.state.engine) as db:
        db.execute(update(Login).values(expires=int(time()) - 1))
        db.commit()
    assert client.get(API + "/me").json()["username"] is None
    assert client.put(API + "/favorites/sakura").status_code == 401


def test_concurrent_favorites(client):
    sign_in(client)
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(
            pool.map(
                lambda _: client.put(API + "/favorites/sakura").status_code, range(6)
            )
        )
    assert results == [200] * 6
    assert client.get(API + "/me").json()["favorites"] == ["sakura"]
    sign_in(client, "second")
    assert client.get(API + "/me").json()["favorites"] == []


def test_request_validation(client):
    assert (
        client.post(
            API + "/logout", headers={"Sec-Fetch-Site": "cross-site"}
        ).status_code
        == 403
    )
    probe = "short"
    invalid = client.post(API + "/login", json={"username": "test", "password": probe})
    assert invalid.status_code == 422 and probe not in invalid.text
    assert (
        client.post(
            API + "/login",
            json={"username": "test", "password": secrets.token_urlsafe()},
        ).status_code
        == 401
    )


def test_publish(client):
    sign_in(client, "editor", True)
    assert client.post(API + "/admin/songs", json=SONG).status_code == 201
    assert client.post(API + "/admin/songs", json=SONG).status_code == 409
    assert client.post(API + "/admin/schedule", json={}).status_code == 404
    assert (
        client.post(API + "/admin/songs", json={**SONG, "title": " "}).status_code
        == 422
    )
    catalog = client.get(API + "/catalog").json()
    assert catalog["songs"][-1]["demo"] is False
    assert "schedule" not in catalog


def test_unique_operation_ids(client):
    operations = [
        endpoint["operationId"]
        for path in client.get("/openapi.json").json()["paths"].values()
        for endpoint in path.values()
    ]
    assert len(operations) == len(set(operations))
