import secrets
from time import time

from fastapi import HTTPException, Request
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import Settings
from app.models import Account, EmailCode, Login
from app.schemas import CODE_DIGITS, CodeRequest, PasswordChange, VerifiedPassword
from app.services import mail
from app.services.accounts import COOKIE, digest, passwords

TTL = 600
COOLDOWN = 60
MAX_TRIES = 5


def mailbox_key(email: str, purpose: str) -> str:
    return digest(f"{purpose}:{email}")


def send_code(db: Session, settings: Settings, data: CodeRequest):
    # 不根据账号是否存在改变响应或投递时序。只有验证通过后才提示邮箱是否已注册。
    key = mailbox_key(data.email, data.purpose)
    now = int(time())
    limited = HTTPException(429, "发送过于频繁，请 60 秒后再试")
    last = db.scalar(select(EmailCode.sent_at).where(EmailCode.key == key))
    if last is not None and last > now - COOLDOWN:
        raise limited
    code = str(secrets.randbelow(10**CODE_DIGITS)).zfill(CODE_DIGITS)
    hashed = passwords.hash(code)
    # 原子替换旧码；先提交再连接 SMTP，避免占用写锁。
    db.execute(delete(EmailCode).where(EmailCode.sent_at <= now - TTL))
    db.execute(
        delete(EmailCode).where(
            EmailCode.key == key, EmailCode.sent_at <= now - COOLDOWN
        )
    )
    db.add(EmailCode(key=key, code_hash=hashed, sent_at=now, attempts=MAX_TRIES))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise limited from None
    try:
        mail.deliver(settings, data.email, data.purpose, code)
    except HTTPException:
        db.execute(
            delete(EmailCode).where(EmailCode.key == key, EmailCode.code_hash == hashed)
        )
        db.commit()
        raise


def consume(db: Session, data: VerifiedPassword, purpose: str) -> None:
    key = mailbox_key(data.email, purpose)
    row = db.get(EmailCode, key)
    invalid = HTTPException(400, "验证码无效或已过期，请重新获取")
    if not row or not row.attempts or row.sent_at <= int(time()) - TTL:
        raise invalid
    match = passwords.verify(data.code.get_secret_value(), row.code_hash)
    # 校验与消费只允许命中同一版本的验证码，防止并发重放或误用重发前的旧码。
    result = db.execute(
        update(EmailCode)
        .where(
            EmailCode.key == key,
            EmailCode.code_hash == row.code_hash,
            EmailCode.attempts > 0,
            EmailCode.sent_at > int(time()) - TTL,
        )
        .values(attempts=0 if match else EmailCode.attempts - 1)
    )
    if not match or result.rowcount != 1:
        db.commit()
        raise invalid


def register(db: Session, data: VerifiedPassword) -> Account:
    consume(db, data, "register")
    if db.scalar(select(Account.id).where(Account.email == data.email)):
        db.commit()
        raise HTTPException(409, "该邮箱已注册，请登录或找回密码")
    account = Account(
        username="fan_" + secrets.token_hex(10),
        email=data.email,
        password_hash=passwords.hash(data.password.get_secret_value()),
        admin=False,
    )
    db.add(account)
    db.flush()
    return account


def replace_password(db: Session, account: Account, password: str) -> None:
    account.password_hash = passwords.hash(password)
    db.execute(delete(Login).where(Login.account_id == account.id))


def change_password(
    db: Session, request: Request, account: Account, data: PasswordChange
) -> None:
    # 与邮箱重置保持相同的加锁顺序。验证失败时事务回滚，原验证码仍可使用。
    if account.email:
        db.execute(
            update(EmailCode)
            .where(EmailCode.key == mailbox_key(account.email, "reset"))
            .values(attempts=0)
        )
    db.refresh(account, with_for_update=True)
    login = db.get(Login, digest(request.cookies[COOKIE]), with_for_update=True)
    if not login or login.expires <= int(time()) or account.disabled:
        raise HTTPException(401, "请重新登录")
    current = data.current_password.get_secret_value()
    if not passwords.verify(current, account.password_hash):
        raise HTTPException(400, "当前密码错误")
    new = data.new_password.get_secret_value()
    if new == current:
        raise HTTPException(400, "新密码不能与当前密码相同")
    replace_password(db, account, new)


def reset_password(db: Session, data: VerifiedPassword) -> None:
    consume(db, data, "reset")
    account = db.scalar(
        select(Account).where(Account.email == data.email).with_for_update()
    )
    # 按收件地址精确比对，不依赖数据库的字符排序规则。
    if not account or account.email != data.email:
        db.commit()
        raise HTTPException(400, "该邮箱尚未注册，请先注册")
    replace_password(db, account, data.password.get_secret_value())
    db.commit()
