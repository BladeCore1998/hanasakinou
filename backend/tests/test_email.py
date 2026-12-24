import secrets
import smtplib
from concurrent.futures import ThreadPoolExecutor
from email import policy
from email.parser import BytesParser
from time import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models import EmailCode, Login
from app.services import mail
from tests.conftest import API, HEADERS

EMAIL = "guest@example.com"
SEND = API + "/auth/email-code"
REGISTER = API + "/auth/register"
RESET = API + "/auth/reset-password"
CHANGE = API + "/auth/change-password"
BIND = API + "/auth/bind-email"
GAME = API + "/games/versions"


@pytest.fixture
def inbox(monkeypatch):
    messages = {}

    def deliver(settings, address, purpose, code):
        messages[(address, purpose)] = code

    monkeypatch.setattr(mail, "deliver", deliver)
    return messages


def issue(client, inbox, purpose="register"):
    request = {"email": EMAIL.upper(), "purpose": purpose}
    response = client.post(SEND, json=request)
    assert response.status_code == 200 and response.json()["sent"] is True
    assert client.post(SEND, json=request).status_code == 429
    code = inbox[EMAIL, purpose]
    assert len(code) == 4 and code.isascii() and code.isdigit()
    return {
        "email": EMAIL,
        "code": code,
        "password": secrets.token_urlsafe(),
    }


@pytest.mark.parametrize(
    ("purpose", "action"), [("register", "注册账号"), ("reset", "重置密码"), ("bind", "绑定邮箱")]
)
def test_verification_message(purpose, action):
    mail_message = mail.verification_message(
        "sender@example.com", EMAIL, purpose, "0037"
    )
    message = BytesParser(policy=policy.default).parsebytes(mail_message.as_bytes())
    assert action in message["Subject"] and "0037" not in message["Subject"]
    plain = message.get_body(("plain",)).get_content()
    html = message.get_body(("html",)).get_content()
    for body in (plain, html):
        assert action in body and body.count("0037") == 1
        assert "10 分钟" in body and "请勿" in body
    (avatar,) = (
        part for part in message.walk() if part.get_content_type() == "image/png"
    )
    assert avatar.get_content_disposition() == "inline"
    assert "cid:" + avatar["Content-ID"][1:-1] in html


@pytest.mark.parametrize(
    ("result", "reason", "label"),
    [
        ("投稿已退回", "请修改 <说明> & 封面\n再提交", "退回原因"),
        ("投稿已退回", "", "退回原因"),
        ("审核通过，作品已上线", "谢谢投稿", "管理员说明"),
        ("管理员已下架作品", "", "管理员说明"),
    ],
)
def test_review_message(result, reason, label):
    sender = "sender@example.com"
    msg = mail.review_message(sender, EMAIL, "<花灯>", result, reason)
    msg = BytesParser(policy=policy.default).parsebytes(msg.as_bytes())
    assert msg["To"] == EMAIL and msg["From"] == sender
    assert result in msg["Subject"]
    plain = msg.get_body(("plain",)).get_content()
    html = msg.get_body(("html",)).get_content()
    assert "<花灯>" in plain and "&lt;花灯&gt;" in html and "<花灯>" not in html
    rejected = result == "投稿已退回"
    for body in (plain, html):
        assert result in body and "我的投稿" in body
        assert (label in body) == bool(reason)
        assert ("编辑资料" in body) == rejected
        assert ("上传新版" in body) == rejected
    if reason:
        assert reason in plain
        expected = "请修改 &lt;说明&gt; &amp; 封面<br>再提交" if rejected else reason
        assert expected in html
    images = [part for part in msg.walk() if part.get_content_type() == "image/png"]
    assert len(images) == 2
    for part in images:
        assert part.get_content_disposition() == "inline"
        assert "cid:" + part["Content-ID"][1:-1] in html


def test_leading_zero_and_invalid_code_formats(client, inbox, monkeypatch):
    monkeypatch.setattr("app.services.verification.secrets.randbelow", lambda _: 7)
    data = issue(client, inbox)
    assert data["code"] == "0007"
    for invalid in ("007", "00007", "00000007", "０００７", "000a", 7):
        assert client.post(REGISTER, json={**data, "code": invalid}).status_code == 422
    assert client.post(REGISTER, json=data).status_code == 201


def test_new_password_length_limits(client, inbox):
    for path, purpose, length in [(REGISTER, "register", 8), (RESET, "reset", 64)]:
        data = issue(client, inbox, purpose)
        for size in (7, 65):
            data["password"] = "a" * size
            assert client.post(path, json=data).status_code == 422
        data["password"] = "a" * length
        assert client.post(path, json=data).is_success
        login = {"username": EMAIL, "password": data["password"]}
        assert client.post(API + "/login", json=login).status_code == 200


def test_register_login_reset_game(client, inbox):
    assert client.get(GAME).status_code == 401
    account = issue(client, inbox)
    assert client.post(RESET, json=account).status_code == 400
    result = client.post(REGISTER, json=account)
    assert result.status_code == 201
    assert result.json()["admin"] is False
    assert result.json()["email"] == EMAIL
    nickname = result.json()["nickname"]
    assert nickname.startswith("小花浓") and len(nickname) == 9 and nickname[3:].isdigit()
    assert client.get(API + "/me").json()["nickname"] == nickname
    assert client.post(REGISTER, json=account).status_code == 400
    client.headers["X-Hana-Account"] = result.json()["username"]
    assert client.get(GAME).json() == []
    login = {"username": EMAIL.upper(), "password": account["password"]}
    with TestClient(client.app, headers=HEADERS) as second:
        assert second.post(API + "/login", json=login).status_code == 200
        replacement = issue(client, inbox, "reset")
        assert client.post(RESET, json=replacement).status_code == 200
        assert client.post(RESET, json=replacement).status_code == 400
        assert second.get(API + "/me").json()["username"] is None
        assert client.get(GAME).status_code == 401
        assert client.post(API + "/login", json=login).status_code == 401
        login["password"] = replacement["password"]
        assert client.post(API + "/login", json=login).status_code == 200
        with Session(client.app.state.engine) as db:
            assert len(list(db.scalars(select(Login)))) == 1


def test_change_password_requires_current_account(client, inbox):
    data = issue(client, inbox)
    change = {"current_password": data["password"], "new_password": secrets.token_urlsafe()}
    assert client.post(CHANGE, json=change).status_code == 401
    user = client.post(REGISTER, json=data).json()
    client.headers["X-Hana-Account"] = "other"
    assert client.post(CHANGE, json=change).status_code == 409
    client.headers["X-Hana-Account"] = user["username"]
    for invalid in ({"email": EMAIL}, {"new_password": "a" * 7}, {"new_password": "a" * 65}):
        result = client.post(CHANGE, json=change | invalid)
        assert result.status_code == 422 and data["password"] not in result.text
    reset = issue(client, inbox, "reset")
    for invalid in ({"current_password": secrets.token_urlsafe()}, {"new_password": data["password"]}):
        assert client.post(CHANGE, json=change | invalid).status_code == 400
    assert client.get(API + "/me").json() == user
    assert client.post(RESET, json=reset).status_code == 200


def test_change_password_rotates_session_and_revokes_reset_code(client, inbox):
    data = issue(client, inbox)
    user = client.post(REGISTER, json=data).json()
    client.headers["X-Hana-Account"] = user["username"]
    login = {"username": EMAIL, "password": data["password"]}
    change = {"current_password": data["password"], "new_password": secrets.token_hex(32)}
    original = client.cookies["hana_session"]
    with TestClient(client.app, headers=HEADERS) as second:
        assert second.post(API + "/login", json=login).status_code == 200
        reset = issue(client, inbox, "reset")
        assert client.post(CHANGE, json=change).json() == {"updated": True}
        assert client.cookies["hana_session"] != original
        assert client.get(API + "/me").json() == user
        assert second.get(API + "/me").json()["username"] is None
        assert second.post(RESET, json=reset).status_code == 400
        assert second.post(API + "/login", json=login).status_code == 401
        login["password"] = change["new_password"]
        assert second.post(API + "/login", json=login).json() == user


def test_lockout_expiry_and_resend(client, inbox):
    valid = issue(client, inbox)
    with Session(client.app.state.engine) as db:
        assert db.scalar(select(EmailCode)).code_hash != valid["code"]
    wrong = {**valid, "code": "0000" if valid["code"] != "0000" else "1111"}
    for _ in range(5):
        assert client.post(REGISTER, json=wrong).status_code == 400
    assert client.post(REGISTER, json=valid).status_code == 400
    with Session(client.app.state.engine) as db:
        db.execute(update(EmailCode).values(sent_at=int(time()) - 61))
        db.commit()
    fresh = issue(client, inbox)
    with Session(client.app.state.engine) as db:
        db.execute(update(EmailCode).values(sent_at=int(time()) - 601))
        db.commit()
    assert client.post(REGISTER, json=fresh).status_code == 400


def test_invalid_address_and_disabled_delivery(client):
    assert (
        client.post(SEND, json={"email": "bad", "purpose": "register"}).status_code
        == 422
    )
    settings = client.app.state.settings
    settings.smtp_host = ""
    for _ in range(2):
        response = client.post(SEND, json={"email": EMAIL, "purpose": "reset"})
        assert response.status_code == 503 and "fallback" not in response.json()
    with Session(client.app.state.engine) as db:
        assert db.scalar(select(EmailCode)) is None


def failed_registration(client, monkeypatch, email=EMAIL):
    settings = client.app.state.settings
    settings.smtp_host = "smtp.example.invalid"
    settings.mail_from = "sender@example.com"

    def refused(*args, **kwargs):
        raise smtplib.SMTPDataError(554, b"private diagnostics")

    with monkeypatch.context() as patch:
        patch.setattr(smtplib, "SMTP_SSL", refused)
        result = client.post(SEND, json={"email": email, "purpose": "register"})
    assert result.status_code == 503 and "private diagnostics" not in result.text
    fallback = result.json()["fallback"]
    assert len(fallback["code"]) == 4 and fallback["code"].isdigit()
    return {
        "email": email, "code": fallback["code"], "fallback_username": fallback["username"],
        "password": secrets.token_urlsafe(),
    }


def test_mail_outage_registers_only_unbound_account(client, monkeypatch, caplog):
    data = failed_registration(client, monkeypatch)
    assert "type=SMTPDataError smtp_code=554" in caplog.text
    assert "private diagnostics" not in caplog.text and EMAIL not in caplog.text
    assert client.post(SEND, json={"email": EMAIL, "purpose": "register"}).status_code == 429
    normal = {k: v for k, v in data.items() if k != "fallback_username"}
    assert client.post(REGISTER, json=normal).status_code == 400
    assert client.post(REGISTER, json={**data, "email": "other@example.com"}).status_code == 400
    assert client.post(REGISTER, json={**data, "fallback_username": "fan_" + "a" * 20}).status_code == 400
    assert client.post(RESET, json=data).status_code == 422
    assert client.post(RESET, json=normal).status_code == 400
    result = client.post(REGISTER, json=data)
    assert result.status_code == 201
    user = result.json()
    assert user["username"] == data["fallback_username"] and user["email"] is None
    assert not user["admin"] and client.get(API + "/me").json() == user
    assert client.post(REGISTER, json=data).status_code == 400
    client.post(API + "/logout")
    login = {"username": EMAIL, "password": data["password"]}
    assert client.post(API + "/login", json=login).status_code == 401
    assert client.post(API + "/login", json={**login, "username": user["username"]}).json() == user


def test_fallback_expires_and_is_superseded(client, monkeypatch):
    data = failed_registration(client, monkeypatch)
    with Session(client.app.state.engine) as db:
        db.execute(update(EmailCode).values(sent_at=int(time()) - 601))
        db.commit()
    assert client.post(REGISTER, json=data).status_code == 400
    fresh = failed_registration(client, monkeypatch)
    with Session(client.app.state.engine) as db:
        db.execute(update(EmailCode).values(sent_at=int(time()) - 61))
        db.commit()
    monkeypatch.setattr(mail, "deliver", lambda *args: None)
    assert client.post(SEND, json={"email": EMAIL, "purpose": "register"}).status_code == 200
    assert client.post(REGISTER, json=fresh).status_code == 400


def test_outage_never_changes_existing_email_owner(client, monkeypatch):
    codes = {}
    signup = {"email": EMAIL, "purpose": "register"}
    with monkeypatch.context() as patch:
        patch.setattr(mail, "deliver", lambda _, email, purpose, code: codes.update({purpose: code}))
        assert client.post(SEND, json=signup).status_code == 200
    password = secrets.token_urlsafe()
    owner = {"email": EMAIL, "password": password, "code": codes["register"]}
    assert client.post(REGISTER, json={**owner, "fallback_username": "fan_" + "a" * 20}).status_code == 400
    original = client.post(REGISTER, json=owner).json()
    client.post(API + "/logout")
    with Session(client.app.state.engine) as db:
        db.execute(update(EmailCode).values(sent_at=int(time()) - 61))
        db.commit()
    again = failed_registration(client, monkeypatch)
    assert client.post(REGISTER, json=again).json()["email"] is None
    assert client.post(API + "/login", json={"username": EMAIL, "password": password}).json() == original


def test_fallback_replaces_mail_code_and_can_only_be_used_once(client, monkeypatch):
    from fastapi import HTTPException

    sent = []

    def timed_out(settings, address, purpose, code):
        sent.append(code)
        raise HTTPException(503, "timeout")

    monkeypatch.setattr(mail, "deliver", timed_out)
    result = client.post(SEND, json={"email": EMAIL, "purpose": "register"})
    fallback = result.json()["fallback"]
    assert fallback["code"] != sent[0]
    normal = {"email": EMAIL, "password": secrets.token_urlsafe(), "code": sent[0]}
    assert client.post(REGISTER, json=normal).status_code == 400
    data = {**normal, "code": fallback["code"], "fallback_username": fallback["username"]}
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: client.post(REGISTER, json=data).status_code, range(2)))
    assert sorted(results) == [201, 400]


def test_bind_after_recovery_requires_password_and_real_code(client, monkeypatch):
    data = failed_registration(client, monkeypatch)
    user = client.post(REGISTER, json=data).json()
    request = {"email": EMAIL, "purpose": "bind"}
    assert client.post(SEND, json=request).status_code == 409
    client.headers["X-Hana-Account"] = user["username"]
    client.app.state.settings.smtp_host = ""
    failed = client.post(SEND, json=request)
    assert failed.status_code == 503 and "fallback" not in failed.json()
    assert client.post(BIND, json=data).status_code == 422
    delivered = {}
    monkeypatch.setattr(mail, "deliver", lambda _, email, purpose, code: delivered.update({purpose: code}))
    assert client.post(SEND, json=request).status_code == 200
    bind = {"email": EMAIL, "password": data["password"], "code": delivered["bind"]}
    assert client.post(BIND, json={**bind, "password": secrets.token_urlsafe()}).status_code == 400
    assert client.post(BIND, json=bind).json() == {**user, "email": EMAIL}
    assert client.post(BIND, json=bind).status_code == 409
    client.post(API + "/logout")
    assert client.post(API + "/login", json={"username": EMAIL, "password": data["password"]}).status_code == 200


def test_single_use_under_concurrency(client, inbox):
    data = issue(client, inbox)
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(
            pool.map(lambda _: client.post(REGISTER, json=data).status_code, range(2))
        )
    assert sorted(results) == [201, 400]


def test_verified_mail_cannot_change_another_account(client, inbox):
    data = issue(client, inbox)
    assert client.post(REGISTER, json=data).status_code == 201
    different = {"email": "other@example.com", "purpose": "reset"}
    assert client.post(SEND, json=different).status_code == 200
    reset = {
        "email": EMAIL,
        "code": inbox[different["email"], "reset"],
        "password": secrets.token_urlsafe(),
    }
    assert client.post(RESET, json=reset).status_code == 400
    assert client.get(API + "/me").json()["email"] == EMAIL


def test_existing_accounts_after_migration(database):
    from alembic import command
    from sqlalchemy import text

    from app.config import Settings
    from app.db import build_engine
    from app.main import create_app
    from app.services.accounts import passwords

    command.upgrade(database, "0001")
    password = secrets.token_hex(64)
    engine = build_engine(Settings())
    with engine.begin() as con:
        con.execute(
            text(
                "INSERT INTO accounts (username, password_hash, admin) VALUES (:name,:hashed,0)"
            ),
            {"name": "legacy", "hashed": passwords.hash(password)},
        )
    engine.dispose()
    command.upgrade(database, "head")
    with TestClient(create_app()) as c:
        response = c.post(
            API + "/login",
            headers=HEADERS,
            json={"username": "legacy", "password": password},
        )
        assert response.status_code == 200
        assert response.json()["email"] is None
        assert response.json()["nickname"].startswith("小花浓")
        assert len(response.json()["nickname"]) == 9
        change = {"current_password": password, "new_password": secrets.token_hex(4)}
        c.headers.update(HEADERS | {"X-Hana-Account": "legacy"})
        assert c.post(CHANGE, json=change).status_code == 200
        login = {"username": "legacy", "password": change["new_password"]}
        assert c.post(API + "/login", json=login).status_code == 200
