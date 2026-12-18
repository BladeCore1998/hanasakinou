import pathlib
from typing import Annotated, Literal

from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response
from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from app.db import session
from app.models import Account, EmailCode, EncoreRound, Favorite, Login, Song
from app.repositories.catalog import catalog, set_favorite
from app.schemas import (
    Catalog,
    CodeRequest,
    LoginData,
    RoleChange,
    SongStatus,
    SongWrite,
    VerifiedPassword,
    Viewer,
)
from app.services import accounts, covers, encore, verification
from app.services.song_art import apply_song
from app.services.song_csv import ImportSongs, export_songs, import_songs

router = APIRouter(prefix="/api/v1")
HEAD = ScriptDirectory.from_config(
    Config(str(pathlib.Path(__file__).resolve().parents[3] / "alembic.ini"))
).get_current_head()
DB = Annotated[Session, Depends(session)]


@router.get("/health")
async def health() -> dict[str, str]:
    return {"service": "hanasakinou-py", "status": "ok"}


@router.get("/ready")
def ready(db: DB) -> dict[str, str]:
    if db.scalar(text("SELECT version_num FROM alembic_version")) != HEAD:
        raise HTTPException(503, "数据库需要迁移")
    for model in (Song, Account, EmailCode, Favorite, Login, EncoreRound):
        db.execute(select(model).limit(0))
    return {"status": "ready"}


@router.get("/catalog")
def list_content(db: DB) -> Catalog:
    return catalog(db)


@router.get("/me")
def me(db: DB, request: Request) -> Viewer:
    return accounts.viewer(db, accounts.current(db, request))


@router.post("/login")
def login(db: DB, request: Request, response: Response, data: LoginData) -> Viewer:
    account = accounts.login(db, request, response, data)
    return accounts.viewer(db, account)


@router.post("/auth/email-code")
def email_code(db: DB, request: Request, data: CodeRequest) -> dict[str, bool]:
    verification.send_code(db, request.app.state.settings, data)
    return {
        "sent": True,
        "preview": request.app.state.settings.smtp_security == "loopback",
    }


@router.post("/auth/register", status_code=201)
def register(
    db: DB, request: Request, response: Response, data: VerifiedPassword
) -> Viewer:
    account = verification.register(db, data)
    accounts.open_session(db, request, response, account)
    return accounts.viewer(db, account)


@router.post("/auth/reset-password")
def reset_password(db: DB, data: VerifiedPassword) -> dict[str, bool]:
    verification.reset_password(db, data)
    return {"reset": True}


@router.post("/logout")
def logout(db: DB, request: Request, response: Response) -> Viewer:
    accounts.logout(db, request, response)
    return Viewer()


def authenticated(request: Request, db: DB) -> Account:
    account = accounts.current(db, request)
    if not account:
        raise HTTPException(401, "请重新登录")
    if request.headers.get("X-Hana-Account") != account.username:
        raise HTTPException(409, "当前账号已更改，请刷新页面")
    return account


@router.post("/games/encore/start")
def start_encore(
    db: DB,
    account: Annotated[Account, Depends(authenticated)],
    data: encore.Start | None = None,
):
    return encore.start(db, account, data or encore.Start())


@router.post("/games/encore/settle")
def settle_encore(
    db: DB, account: Annotated[Account, Depends(authenticated)], data: encore.Replay
):
    return encore.settle(db, account, data)


@router.get("/games/encore/rankings")
def encore_rankings(
    db: DB, request: Request, kind: Literal["score", "speed"] = "score"
):
    return encore.rankings(db, accounts.current(db, request), kind)


@router.put("/favorites/{song_id}")
@router.delete("/favorites/{song_id}")
def favorite(
    request: Request,
    db: DB,
    account: Annotated[Account, Depends(authenticated)],
    song_id: Annotated[str, Path(pattern=r"^[a-z0-9_-]{1,64}$")],
) -> Viewer:
    set_favorite(db, account.id, song_id, request.method == "PUT")
    return accounts.viewer(db, account)


def require_admin(account: Annotated[Account, Depends(authenticated)]) -> Account:
    if not account.admin:
        raise HTTPException(403, "需要管理员权限")
    return account


Admin = Annotated[Account, Depends(require_admin)]
SongKey = Annotated[str, Path(pattern=r"^[a-z0-9_-]{1,64}$")]


@router.get("/admin/songs", dependencies=[Depends(require_admin)])
def list_songs(db: DB) -> Catalog:
    return catalog(db, include_drafts=True)


@router.get("/admin/songs/export", dependencies=[Depends(require_admin)])
def download_songs(db: DB, template: bool = False) -> dict[str, str]:
    return {"content": export_songs(db, template)}


@router.post("/admin/songs/import", dependencies=[Depends(require_admin)])
def upload_songs(db: DB, data: ImportSongs) -> dict[str, int]:
    return import_songs(db, data)


@router.get("/songs/{song_id}/cover/{digest}")
def song_cover(db: DB, request: Request, song_id: SongKey,
               digest: Annotated[str, Path(pattern=r"^[a-f0-9]{64}$")]) -> Response:
    song = db.get(Song, song_id)
    if not song or song.cover_hash != digest:
        raise HTTPException(404, "未找到封面")
    if not song.published:
        viewer = accounts.current(db, request)
        if not viewer or not viewer.admin:
            raise HTTPException(404, "未找到封面")
    return Response(song.cover_data, media_type="image/webp")


@router.post("/admin/songs", dependencies=[Depends(require_admin)], status_code=201)
def add_song(db: DB, data: SongWrite) -> dict[str, bool]:
    song = Song(id=data.id)
    apply_song(song, data)
    db.add(song)
    db.commit()
    return {"created": True}


@router.put("/admin/songs/{song_id}", dependencies=[Depends(require_admin)])
def edit_song(db: DB, song_id: SongKey, data: SongWrite) -> dict[str, bool]:
    if song_id != data.id:
        raise HTTPException(400, "歌曲编号不可更改")
    song = db.get(Song, song_id, with_for_update=True)
    if not song:
        raise HTTPException(404, "歌曲已不存在")
    apply_song(song, data)
    db.commit()
    return {"updated": True}


@router.patch("/admin/songs/{song_id}", dependencies=[Depends(require_admin)])
def change_song(db: DB, song_id: SongKey, data: SongStatus) -> dict[str, bool]:
    song = db.get(Song, song_id, with_for_update=True)
    if not song:
        raise HTTPException(404, "歌曲已不存在")
    for key, value in data.model_dump(exclude_none=True).items():
        setattr(song, key, value)
    db.commit()
    return {"updated": True}


@router.delete("/admin/songs/{song_id}", dependencies=[Depends(require_admin)])
def remove_song(db: DB, song_id: SongKey) -> dict[str, bool]:
    db.execute(delete(Song).where(Song.id == song_id))
    db.commit()
    return {"deleted": True}


@router.get("/admin/covers", dependencies=[Depends(require_admin)])
def find_covers(
    db: DB,
    title: Annotated[str, Query(min_length=1, max_length=100)],
    artist: Annotated[str, Query(min_length=1, max_length=100)],
) -> list[dict[str, str]]:
    if not title.strip() or not artist.strip():
        raise HTTPException(400, "请先填写歌名与歌手")
    # 第三方网络查询期间释放数据库连接。
    db.close()
    return covers.lookup(title.strip(), artist.strip())


@router.get("/admin/users", dependencies=[Depends(require_admin)])
def list_users(
    db: DB,
    page: Annotated[int, Query(ge=1, le=1000000)] = 1,
    q: Annotated[str, Query(max_length=254)] = "",
):
    users = select(Account)
    if key := q.strip():
        users = users.where(
            Account.username.icontains(key, autoescape=True)
            | Account.email.icontains(key, autoescape=True)
        )
    total = db.scalar(select(func.count()).select_from(users.subquery()))
    rows = db.scalars(
        users.order_by(Account.id.desc()).offset((page - 1) * 10).limit(10)
    )
    return {
        "total": total,
        "users": [
            {"id": a.id, "username": a.username, "email": a.email, "admin": a.admin}
            for a in rows
        ],
    }


@router.put("/admin/users/{user_id}/role")
def change_role(db: DB, admin: Admin, user_id: int, data: RoleChange):
    if admin.id == user_id:
        raise HTTPException(409, "不能更改自己的角色")
    # 同步复核操作者和目标角色，按主键加锁，避免两个管理员互相撤权。
    locked = {
        a.id: a
        for a in db.scalars(
            select(Account)
            .where(Account.id.in_([admin.id, user_id]))
            .order_by(Account.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    }
    if admin.id not in locked or not locked[admin.id].admin:
        raise HTTPException(403, "需要管理员权限")
    user = locked.get(user_id)
    if not user:
        raise HTTPException(404, "账号不存在")
    if user.admin != data.admin:
        user.admin = data.admin
        db.execute(delete(Login).where(Login.account_id == user_id))
    db.commit()
    return {"updated": True}
