import argparse
from pathlib import Path
from getpass import getpass

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import Settings
from app.db import build_engine
from app.models import Song
from app.schemas import Credentials, SongIn
from app.services.accounts import create_account
from app.services.game_files import discard_incomplete


def seed(db: Session):
    if db.scalar(select(Song.id).limit(1)):
        print("已有内容，跳过示例导入")
        return
    for index, (key, title, artist, language) in enumerate(
        [
            ("sakura", "樱花草", "Sweety", "中文"),
            ("night", "夜に駆ける", "YOASOBI", "日语"),
            ("summer", "晴天", "周杰伦", "中文"),
            ("sunset", "夕日坂", "doriko", "日语"),
        ],
        1,
    ):
        song = SongIn(
            id=key, title=title, artist=artist, language=language, cover=index, position=index
        )
        db.add(Song(**song.model_dump(), demo=True))
    db.commit()


def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("seed-demo")
    commands.add_parser("clean-game-uploads")
    create = commands.add_parser("create-user")
    create.add_argument("username")
    create.add_argument("--admin", action="store_true")
    args = parser.parse_args()
    settings = Settings()
    with Session(build_engine(settings)) as db:
        if args.command == "clean-game-uploads":
            discard_incomplete(db, Path(settings.game_storage))
            return
        if args.command == "seed-demo":
            seed(db)
            return
        password = getpass("密码（8 至 64 个字符）: ")
        if password != getpass("再次输入: "):
            parser.error("两次密码不一致")
        try:
            create_account(
                db, Credentials(username=args.username, password=password), args.admin
            )
        except ValidationError:
            parser.error(
                "账号需 3 至 32 个小写英文字母、数字或下划线，密码需 8 至 64 个字符"
            )
        except IntegrityError:
            parser.error("账号已存在")


if __name__ == "__main__":
    main()
