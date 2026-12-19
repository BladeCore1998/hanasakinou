"""本机预览使用独立数据库与回环 SMTP，测试邮件绝不投向公网。"""

import os
import secrets
from email import policy
from email.parser import BytesParser
from pathlib import Path

import uvicorn
from aiosmtpd.controller import Controller
from alembic import command
from alembic.config import Config
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.cli import seed
from app.config import Settings
from app.db import build_engine
from app.main import create_app
from app.models import Account, Song
from app.schemas import Credentials
from app.services.accounts import create_account
from dev.mysql import local_mysql


class Inbox:
    def __init__(self, path: Path):
        self.path = path

    async def handle_DATA(self, server, session, envelope):
        message = BytesParser(policy=policy.default).parsebytes(envelope.content)
        # 仅保留最后一封本地测试邮件，不输出到服务日志。
        temp = self.path.with_suffix(".tmp")
        text = message.get_body(preferencelist=("plain",)).get_content()
        temp.write_text(text, encoding="utf-8")
        temp.replace(self.path)
        return "250 OK"


def local_settings(
    database: dict[str, str], port: int, *, preview_art: bool = False
) -> Settings:
    Settings.model_config["env_file"] = None
    for key in list(os.environ):
        if key.lower() in Settings.model_fields:
            del os.environ[key]
    os.environ.update(database)
    settings = Settings(
        game_storage_backend="local",
        game_storage=".local-preview/games",
        smtp_host="127.0.0.1",
        smtp_port=port,
        smtp_security="loopback",
        mail_from="preview@example.com",
    )
    assert settings.url.host == "127.0.0.1"
    command.upgrade(Config("alembic.ini"), "head")
    engine = build_engine(settings)
    with Session(engine) as db:
        seed(db)
        # 只扩展最初的四首预览样例，正式库和已有自定义歌单不受影响。
        rows = list(db.scalars(select(Song)))
        if all(row.demo for row in rows) and {row.id for row in rows} == {
            "sakura",
            "night",
            "summer",
            "sunset",
        }:
            if preview_art:
                examples = {
                    ("樱花草", "Sweety"): "abdee92a-93a4-4b88-b277-2e48355c76a7",
                    ("夜に駆ける", "YOASOBI"): "00ad9ca0-651e-49c9-a6bb-7af7860d94ed",
                }
                for row in rows:
                    if not row.release_id:
                        row.release_id = examples.get((row.title, row.artist))
            for index, (title, artist, language) in enumerate(
                [
                    ("小幸运", "田馥甄", "中文"),
                    ("アイドル", "YOASOBI", "日语"),
                    ("遇见", "孙燕姿", "中文"),
                    ("水星记", "郭顶", "中文"),
                    ("Lemon", "米津玄師", "日语"),
                    ("七里香", "周杰伦", "中文"),
                    ("光年之外", "邓紫棋", "中文"),
                    ("花海", "周杰伦", "中文"),
                ],
                5,
            ):
                db.add(
                    Song(
                        id=f"preview-{index}",
                        title=title,
                        artist=artist,
                        language=language,
                        cover=(index - 1) % 4 + 1,
                        position=index,
                        demo=True,
                    )
                )
            db.commit()
    engine.dispose()
    return settings


def run_preview(folder: Path, settings: Settings):
    # 仅本机演示库首次启动时生成随机管理员，不在服务器配置默认口令。
    engine = build_engine(settings)
    with Session(engine) as db:
        if not db.scalar(select(Account.id).where(Account.admin).limit(1)):
            password = secrets.token_urlsafe(20)
            username = "preview_" + secrets.token_hex(4)
            create_account(
                db, Credentials(username=username, password=password), admin=True
            )
            (folder / "admin.txt").write_text(
                f"仅限本机预览\n账号  {username}\n密码  {password}\n", encoding="utf-8"
            )
    engine.dispose()
    mailbox = Controller(
        Inbox(folder / "latest.txt"), hostname="127.0.0.1", port=settings.smtp_port
    )
    mailbox.start()
    try:
        uvicorn.run(create_app(settings), host="127.0.0.1", port=8000)
    finally:
        mailbox.stop()
        (folder / "latest.txt").unlink(missing_ok=True)


if __name__ == "__main__":
    folder = Path(".local-preview")
    with local_mysql(folder / "mysql") as database:
        run_preview(folder, local_settings(database(preview=True), 18025, preview_art=True))
