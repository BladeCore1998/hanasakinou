"""只允许 Playwright 在临时库创建一次性测试账号。"""

import os
from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn
from aiosmtpd.controller import Controller
from sqlalchemy.orm import Session

from app.db import build_engine
from app.main import create_app
from app.schemas import Credentials
from app.services.accounts import create_account
from dev.mysql import local_mysql
from dev.preview import Inbox, local_settings


class TestInbox(Inbox):
    async def handle_DATA(self, server, session, envelope):
        if "outage@example.com" in envelope.rcpt_tos:
            return "554 Test delivery refused"
        return await super().handle_DATA(server, session, envelope)


def main():
    # 两套浏览器测试独立监听 API 和测试收件箱，避免并行执行时争用端口。
    isolated = os.getenv("E2E") == "1"
    port = 18001 if isolated else 8000
    smtp_port = 18026 if isolated else 18027
    with TemporaryDirectory() as tmp, local_mysql(Path(tmp)) as database:
        settings = local_settings(database(), smtp_port)
        settings.game_storage = str(Path(tmp) / "games")
        settings.game_domain = f"localhost:{port}"
        engine = build_engine(settings)
        with Session(engine) as db:
            create_account(
                db,
                Credentials(username="editor", password=os.environ["E2E_PASSWORD"]),
                admin=True,
            )
        engine.dispose()
        path = Path(os.environ["E2E_INBOX"])
        mailbox = Controller(TestInbox(path), hostname="127.0.0.1", port=settings.smtp_port)
        mailbox.start()
        try:
            uvicorn.run(
                create_app(settings), host="127.0.0.1", port=port, log_level="warning"
            )
        finally:
            mailbox.stop()
            path.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
