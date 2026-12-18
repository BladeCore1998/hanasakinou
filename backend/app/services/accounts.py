import hashlib
import secrets
from time import time

from fastapi import HTTPException, Request, Response
from pwdlib import PasswordHash
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models import Account, Login
from app.schemas import Credentials, LoginData, Viewer

COOKIE = "hana_session"
TTL = 7 * 86400
passwords = PasswordHash.recommended()
dummy_hash = passwords.hash(secrets.token_urlsafe(32))


def create_account(db: Session, data: Credentials, admin: bool = False) -> None:
    db.add(
        Account(
            username=data.username,
            admin=admin,
            password_hash=passwords.hash(data.password.get_secret_value()),
        )
    )
    db.commit()


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def current(db: Session, request: Request) -> Account | None:
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    return db.scalar(
        select(Account)
        .join(Login)
        .where(Login.digest == digest(token), Login.expires > int(time()), Account.disabled.is_(False))
    )


def login(
    db: Session, request: Request, response: Response, data: LoginData
) -> Account:
    identity = data.username.strip().lower()
    criterion = (
        Account.email == identity if "@" in identity else Account.username == identity
    )
    account = db.scalar(select(Account).where(criterion).with_for_update())
    valid = passwords.verify(
        data.password.get_secret_value(),
        account.password_hash if account else dummy_hash,
    )
    if not valid or not account:
        raise HTTPException(401, "账号或密码错误")
    if account.disabled:
        raise HTTPException(403, "账号已停用，请联系管理员")
    return open_session(db, request, response, account)


def open_session(
    db: Session, request: Request, response: Response, account: Account
) -> Account:
    token = secrets.token_urlsafe(32)
    now = int(time())
    previous = digest(request.cookies.get(COOKIE, ""))
    db.execute(delete(Login).where((Login.expires <= now) | (Login.digest == previous)))
    db.add(Login(digest=digest(token), account_id=account.id, expires=now + TTL))
    db.commit()
    response.set_cookie(
        COOKIE,
        token,
        max_age=TTL,
        httponly=True,
        samesite="lax",
        secure=request.app.state.settings.secure_cookie,
        path="/api",
    )
    return account


def logout(db: Session, request: Request, response: Response) -> None:
    token = request.cookies.get(COOKIE, "")
    db.execute(delete(Login).where(Login.digest == digest(token)))
    db.commit()
    response.delete_cookie(
        COOKIE,
        path="/api",
        httponly=True,
        secure=request.app.state.settings.secure_cookie,
    )


def avatar_url(account: Account) -> str | None:
    if account.avatar_hash:
        return f"/api/v1/users/{account.id}/avatar/{account.avatar_hash}"
    return None


def viewer(account: Account | None) -> Viewer:
    if account is None:
        return Viewer()
    return Viewer(
        username=account.username,
        email=account.email,
        nickname=account.nickname,
        avatar_url=avatar_url(account),
        admin=account.admin,
    )
