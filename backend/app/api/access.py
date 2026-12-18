from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.db import session
from app.models import Account
from app.services import accounts

DB = Annotated[Session, Depends(session)]


def authenticated(request: Request, db: DB) -> Account:
    account = accounts.current(db, request)
    if not account:
        raise HTTPException(401, "请重新登录")
    if request.headers.get("X-Hana-Account") != account.username:
        raise HTTPException(409, "当前账号已更改，请刷新页面")
    return account


User = Annotated[Account, Depends(authenticated)]


def require_admin(account: User) -> Account:
    if not account.admin:
        raise HTTPException(403, "需要管理员权限")
    return account


Admin = Annotated[Account, Depends(require_admin)]
