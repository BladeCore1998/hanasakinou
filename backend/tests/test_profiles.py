import base64
import secrets
from io import BytesIO

from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Login
from app.schemas import Credentials
from app.services.accounts import create_account
from tests.test_api import API, HEADERS, sign_in

ME = API + "/me"
USERS = API + "/admin/users"


def picture(color="purple"):
    image = BytesIO()
    Image.new("RGB", (540, 360), color).save(image, "PNG")
    return base64.b64encode(image.getvalue()).decode()


def test_profile_and_avatar_permissions(client):
    valid = {"nickname": "  紫藤花  ", "avatar": picture()}
    assert client.patch(ME, json=valid).status_code == 401
    sign_in(client)
    assert client.patch(ME, json=valid, headers={"X-Hana-Account": "wrong"}).status_code == 409
    for bad in ({"nickname": "  "}, {"nickname": "a" * 21}, {"nickname": "a\nb"},
                {"admin": True}, {"email": "other@example.com"}, {"avatar": "abc"}):
        assert client.patch(ME, json=valid | bad).status_code == 422
    assert client.get(ME).json()["avatar_url"] is None
    profile = client.patch(ME, json=valid).json()
    assert profile["nickname"] == "紫藤花" and profile["username"] == "reader"
    url = profile["avatar_url"]
    result = client.get(url)
    assert result.headers["content-type"] == "image/webp"
    assert max(Image.open(BytesIO(result.content)).size) == 256
    assert client.patch(ME, json={"nickname": "新昵称"}).json()["avatar_url"] == url
    with TestClient(client.app, headers=HEADERS) as other:
        assert other.get(url).status_code == 404
        sign_in(other, "another")
        assert other.get(url).status_code == 404
    assert client.patch(ME, json={"nickname": "新昵称", "avatar": None}).json()["avatar_url"] is None
    assert client.get(url).status_code == 404


def test_manage_other_accounts_and_revoke_sessions(client, bucket):
    sign_in(client, "owner", True)
    owner = client.get(USERS).json()["users"][0]["id"]
    disable = {"disabled": True}
    change = {"nickname": "新名字", "reset_avatar": True}
    assert client.put(f"{USERS}/{owner}/status", json=disable).status_code == 409
    assert client.patch(f"{USERS}/{owner}/profile", json=change).status_code == 409
    creds = {"username": "reader", "password": secrets.token_urlsafe()}
    with Session(client.app.state.engine) as db:
        create_account(db, Credentials(**creds))
    with TestClient(client.app, headers=HEADERS) as user:
        assert user.post(API + "/login", json=creds).status_code == 200
        user.headers["X-Hana-Account"] = "reader"
        profile = user.patch(ME, json={"nickname": "测试花", "avatar": picture()}).json()
        assert user.put(f"{USERS}/{owner}/status", json=disable).status_code == 403
        assert user.patch(f"{USERS}/{owner}/profile", json=change).status_code == 403
        row, = client.get(USERS, params={"q": "测试花"}).json()["users"]
        assert row["avatar_url"] == profile["avatar_url"]
        assert client.get(row["avatar_url"]).status_code == 200
        assert len(list(bucket.objects.filter(Prefix="users/avatars/"))) == 1
        path = f"{USERS}/{row['id']}"
        assert client.patch(path + "/profile", json=change).status_code == 200
        assert user.get(ME).json()["nickname"] == "新名字"
        assert user.get(row["avatar_url"]).status_code == 404
        assert not list(bucket.objects.filter(Prefix="users/avatars/"))
        assert client.put(path + "/status", json=disable).status_code == 200
        assert user.get(ME).json()["username"] is None
        assert user.post(API + "/login", json=creds).status_code == 403
        with Session(client.app.state.engine) as db:
            assert not db.scalar(select(Login).where(Login.account_id == row["id"]))
        assert client.put(path + "/status", json={"disabled": False}).status_code == 200
        assert user.get(ME).json()["username"] is None
        assert user.post(API + "/login", json=creds).json()["nickname"] == "新名字"
