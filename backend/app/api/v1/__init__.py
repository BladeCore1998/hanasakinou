import pathlib
from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal

from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response
from sqlalchemy import delete, func, select, text
from app.api.access import Admin, DB, Files, User, authenticated, require_admin
from app.api.v1 import games
from app.models import (
    Account, EmailCode, EncoreRound, Login, Song, Game, GameVersion, GameScore,
    GameAchievement, GamePlayer, GameLike, SiteStats, DailyVisits,
)
from app.repositories.catalog import catalog, move_song
from app.schemas import (
    AccountStatus,
    Catalog,
    CodeRequest,
    EmailBinding,
    LoginData,
    ManagedProfile,
    PasswordChange,
    ProfileChange,
    Registration,
    RoleChange,
    SongCreate,
    SongEdit,
    SongMove,
    SongOut,
    SongStatus,
    VerifiedPassword,
    Viewer,
)
from app.services import accounts, covers, verification
from app.services.images import thumbnail
from app.services.objects import avatar_key, song_cover_key
from app.services.song_art import apply_song
from app.services.song_csv import ImportSongs, export_songs, import_songs
from app.services.uploads import read_image

router = APIRouter(prefix="/api/v1")
HEAD = ScriptDirectory.from_config(
    Config(str(pathlib.Path(__file__).resolve().parents[3] / "alembic.ini"))
).get_current_head()
router.include_router(games.router)


@router.get("/health")
async def health() -> dict[str, str]:
    return {"service": "hanasakinou-py", "status": "ok"}


@router.get("/ready")
def ready(db: DB) -> dict[str, str]:
    if db.scalar(text("SELECT version_num FROM alembic_version")) != HEAD:
        raise HTTPException(503, "数据库需要迁移")
    for model in (Song, Account, EmailCode, Login, EncoreRound, Game, GameVersion, GameScore,
                  GameAchievement, GamePlayer, GameLike, SiteStats, DailyVisits):
        db.execute(select(model).limit(0))
    return {"status": "ready"}


def visit_day():
    return datetime.now(timezone(timedelta(hours=8))).date()


@router.post("/visits")
def record_visit(db: DB):
    day = visit_day()
    # The total row also serializes creation of the first counter of the day.
    stats = db.get(SiteStats, 1, with_for_update=True)
    daily = db.get(DailyVisits, day)
    if daily is None:
        daily = DailyVisits(day=day, visits=0)
        db.add(daily)
    daily.visits += 1
    stats.visits += 1
    db.commit()
    return {"recorded": True}


@router.get("/admin/analytics", dependencies=[Depends(require_admin)])
def analytics(db: DB, period: Literal["7d", "30d", "all"] = "30d"):
    today = visit_day()
    first = db.scalar(select(func.min(DailyVisits.day))) or today
    start = first if period == "all" else today - timedelta(days=6 if period == "7d" else 29)
    counts = {day: visits for day, visits in db.execute(select(DailyVisits.day, DailyVisits.visits).where(
        DailyVisits.day >= start, DailyVisits.day <= today
    ))}
    days = (start + timedelta(days=i) for i in range((today - start).days + 1))
    total = db.get(SiteStats, 1).visits
    recorded = sum(counts.values())
    return {
        "visits": total,
        "period_visits": total if period == "all" else recorded,
        "undated_visits": total - recorded if period == "all" else 0,
        "daily": [{"date": day.isoformat(), "visits": counts.get(day, 0) if day >= first else None}
                  for day in days],
    }


@router.get("/catalog")
def list_content(db: DB) -> Catalog:
    return catalog(db)


@router.get("/me")
def me(db: DB, request: Request) -> Viewer:
    return accounts.viewer(accounts.current(db, request))


@router.patch("/me")
def edit_profile(db: DB, account: User, data: ProfileChange, uploads: Files) -> Viewer:
    if "avatar" in data.model_fields_set:
        image = thumbnail(data.avatar, size=256) if data.avatar is not None else None
        account = db.get(Account, account.id, with_for_update=True, populate_existing=True)
        if not account or account.disabled:
            raise HTTPException(401, "请重新登录")
        uploads.replace_image(account, image)
    account.nickname = data.nickname
    db.commit()
    return accounts.viewer(account)


@router.get("/users/{user_id}/avatar/{digest}")
def avatar(db: DB, request: Request, user_id: int,
           digest: Annotated[str, Path(pattern=r"^[a-f0-9]{64}$")]) -> Response:
    viewer = accounts.current(db, request)
    if not viewer or (viewer.id != user_id and not viewer.admin):
        raise HTTPException(404, "未找到头像")
    row = db.execute(select(Account.avatar_data).where(
        Account.id == user_id, Account.avatar_hash == digest
    )).one_or_none()
    if row is None:
        raise HTTPException(404, "未找到头像")
    db.close()
    image = read_image(request.app.state.objects, avatar_key(user_id, digest), row.avatar_data)
    return Response(image, media_type="image/webp", headers={"X-Content-Type-Options": "nosniff"})


@router.post("/login")
def login(db: DB, request: Request, response: Response, data: LoginData) -> Viewer:
    account = accounts.login(db, request, response, data)
    return accounts.viewer(account)


@router.post("/auth/email-code")
def email_code(
    db: DB, request: Request, response: Response, data: CodeRequest
) -> dict[str, bool] | dict[str, str | dict[str, str]]:
    account = authenticated(request, db) if data.purpose == "bind" else None
    settings = request.app.state.settings
    fallback = verification.send_code(db, settings, data, account)
    if fallback:
        response.status_code = 503
        return {"detail": "邮件暂时无法发送，可使用临时注册码", "fallback": fallback}
    return {
        "sent": True,
        "preview": settings.mail_provider == "smtp" and settings.smtp_security == "loopback",
    }


@router.post("/auth/register", status_code=201)
def register(
    db: DB, request: Request, response: Response, data: Registration
) -> Viewer:
    account = verification.register(db, data)
    accounts.open_session(db, request, response, account)
    return accounts.viewer(account)


@router.post("/auth/bind-email")
def bind_email(db: DB, request: Request, account: User, data: EmailBinding) -> Viewer:
    verification.bind_email(db, request, account, data)
    return accounts.viewer(account)


@router.post("/auth/reset-password")
def reset_password(db: DB, data: VerifiedPassword) -> dict[str, bool]:
    verification.reset_password(db, data)
    return {"reset": True}


@router.post("/auth/change-password")
def change_password(
    db: DB, request: Request, response: Response, account: User, data: PasswordChange
) -> dict[str, bool]:
    verification.change_password(db, request, account, data)
    accounts.open_session(db, request, response, account)
    return {"updated": True}


@router.post("/logout")
def logout(db: DB, request: Request, response: Response) -> Viewer:
    accounts.logout(db, request, response)
    return Viewer()


SongKey = Annotated[str, Path(pattern=r"^[a-z0-9_-]{1,64}$")]


@router.get("/admin/songs", dependencies=[Depends(require_admin)])
def list_songs(db: DB) -> Catalog:
    return catalog(db, include_drafts=True)


@router.get("/admin/songs/export", dependencies=[Depends(require_admin)])
def download_songs(db: DB, template: bool = False) -> dict[str, str]:
    return {"content": export_songs(db, template)}


@router.post("/admin/songs/import", dependencies=[Depends(require_admin)])
def upload_songs(db: DB, data: ImportSongs, uploads: Files) -> dict[str, int]:
    return import_songs(db, data, uploads)


@router.get("/songs/{song_id}/cover/{digest}")
def song_cover(db: DB, request: Request, song_id: SongKey,
               digest: Annotated[str, Path(pattern=r"^[a-f0-9]{64}$")]) -> Response:
    song = db.execute(select(Song.id, Song.published, Song.cover_data).where(
        Song.id == song_id, Song.cover_hash == digest
    )).one_or_none()
    if song is None:
        raise HTTPException(404, "未找到封面")
    if not song.published:
        viewer = accounts.current(db, request)
        if not viewer or not viewer.admin:
            raise HTTPException(404, "未找到封面")
    # 并发加载歌单封面时，不占用数据库连接等待对象存储。
    db.close()
    image = read_image(request.app.state.objects, song_cover_key(song.id, digest), song.cover_data)
    return Response(image, media_type="image/webp", headers={"X-Content-Type-Options": "nosniff"})


@router.post("/admin/songs", dependencies=[Depends(require_admin)], status_code=201)
def add_song(db: DB, data: SongCreate, uploads: Files) -> dict[str, bool | str]:
    song = Song(id=data.id)
    db.add(song)
    apply_song(song, data, uploads)
    db.commit()
    return {"created": True, "id": data.id}


@router.post("/admin/songs/{song_id}/move", dependencies=[Depends(require_admin)])
def reorder_song(db: DB, song_id: SongKey, data: SongMove) -> dict[str, bool]:
    move_song(db, song_id, data.target_id, data.pinned)
    return {"updated": True}


@router.put("/admin/songs/{song_id}", dependencies=[Depends(require_admin)])
def edit_song(db: DB, song_id: SongKey, data: SongEdit, uploads: Files) -> dict[str, bool]:
    if song_id != data.id:
        raise HTTPException(400, "歌曲编号不可更改")
    song = db.get(Song, song_id, with_for_update=True)
    if not song:
        raise HTTPException(404, "歌曲已不存在")
    # 在行锁内比对，覆盖封面、排序、批量导入及发布状态的变化。
    if data.original != SongOut.model_validate(song):
        raise HTTPException(409, "歌曲内容或发布状态已变更，本次修改未保存。请先复制需要保留的内容，再刷新页面重新编辑。")
    apply_song(song, data, uploads)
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
def remove_song(db: DB, song_id: SongKey, uploads: Files) -> dict[str, bool]:
    song = db.get(Song, song_id, with_for_update=True)
    if song:
        uploads.replace_image(song, None)
        db.delete(song)
    db.commit()
    return {"deleted": True}


@router.get("/admin/covers", dependencies=[Depends(require_admin)])
def find_covers(
    db: DB,
    title: Annotated[str, Query(min_length=1, max_length=100)],
    source: covers.Source | Literal["all"] = "all",
) -> list[dict[str, str]]:
    if not title.strip():
        raise HTTPException(400, "请先填写歌名")
    # 第三方网络查询期间释放数据库连接。
    db.close()
    return covers.search(title.strip(), source)


@router.get("/admin/covers/qq/{mid}")
def qq_cover(
    db: DB, request: Request, mid: Annotated[str, Path(pattern=covers.QQ_ALBUM)]
) -> Response:
    # 图片标签没有 X-Hana-Account 请求头，按当前登录会话校验管理员权限。
    viewer = accounts.current(db, request)
    if not viewer or not viewer.admin:
        raise HTTPException(403, "需要管理员权限")
    db.close()
    return Response(covers.qq_image(mid), media_type="image/jpeg")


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
            | Account.nickname.icontains(key, autoescape=True)
        )
    total = db.scalar(select(func.count()).select_from(users.subquery()))
    rows = db.scalars(
        users.order_by(Account.id.desc()).offset((page - 1) * 10).limit(10)
    )
    return {
        "total": total,
        "users": [
            {
                "id": a.id, "username": a.username, "email": a.email,
                "nickname": a.nickname, "avatar_url": accounts.avatar_url(a),
                "admin": a.admin, "disabled": a.disabled,
            }
            for a in rows
        ],
    }


def managed_account(db: DB, admin: Account, user_id: int) -> Account:
    if admin.id == user_id:
        raise HTTPException(409, "不能在用户管理中修改自己的账号")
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
    if admin.id not in locked or not locked[admin.id].admin or locked[admin.id].disabled:
        raise HTTPException(403, "需要管理员权限")
    user = locked.get(user_id)
    if not user:
        raise HTTPException(404, "账号不存在")
    return user


@router.patch("/admin/users/{user_id}/profile")
def moderate_profile(db: DB, admin: Admin, user_id: int, data: ManagedProfile, uploads: Files):
    user = managed_account(db, admin, user_id)
    user.nickname = data.nickname
    if data.reset_avatar:
        uploads.replace_image(user, None)
    db.commit()
    return {"updated": True}


@router.put("/admin/users/{user_id}/status")
def change_status(db: DB, admin: Admin, user_id: int, data: AccountStatus):
    user = managed_account(db, admin, user_id)
    user.disabled = data.disabled
    if data.disabled:
        db.execute(delete(Login).where(Login.account_id == user_id))
    db.commit()
    return {"updated": True}


@router.put("/admin/users/{user_id}/role")
def change_role(db: DB, admin: Admin, user_id: int, data: RoleChange):
    user = managed_account(db, admin, user_id)
    if user.admin != data.admin:
        user.admin = data.admin
        db.execute(delete(Login).where(Login.account_id == user_id))
    db.commit()
    return {"updated": True}
