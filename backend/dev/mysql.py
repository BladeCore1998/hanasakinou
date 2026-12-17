"""预览和测试专用的回环 MySQL 8 实例，不读取业务数据库连接。"""

import os
import re
import secrets
import shutil
import socket
import subprocess
import time
from contextlib import contextmanager
from pathlib import Path

import pymysql
from pydantic_settings import BaseSettings, SettingsConfigDict


class LocalTools(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    mysql_bin: str = ""


@contextmanager
def local_mysql(folder: Path):
    binary = shutil.which("mysqld", path=LocalTools().mysql_bin or None)
    if not binary or not re.search(
        r"\bVer 8\.", subprocess.check_output([binary, "--version"], text=True)
    ):
        raise RuntimeError("请在 backend/.env 中设置 MYSQL_BIN 为 MySQL 8 的 bin 目录")

    folder = folder.resolve()
    folder.mkdir(parents=True, exist_ok=True)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    data = folder / "data"
    args = [
        binary, "--no-defaults", f"--datadir={data}", f"--port={port}",
        "--bind-address=127.0.0.1", "--mysqlx=OFF", "--skip-log-bin",
        "--secure-file-priv=NULL", "--innodb-buffer-pool-size=32M",
        f"--log-error={folder / 'server.log'}",
    ]
    if os.name != "nt":
        args.append(f"--socket={folder / 'mysql.sock'}")
    if not data.exists():
        subprocess.run([*args, "--initialize"], check=True, timeout=90)

    admin, password = secrets.token_hex(24), secrets.token_hex(24)
    init = folder / f"init-{secrets.token_hex(8)}.sql"
    init.write_text(
        f"ALTER USER 'root'@'localhost' IDENTIFIED BY '{admin}';\n"
        f"CREATE USER IF NOT EXISTS 'hana'@'127.0.0.1' IDENTIFIED BY '{password}';\n"
        f"ALTER USER 'hana'@'127.0.0.1' IDENTIFIED BY '{password}';\n",
        encoding="ascii",
    )
    server = subprocess.Popen([*args, f"--init-file={init}"])
    connection = None
    try:
        deadline = time.monotonic() + 45
        while server.poll() is None and time.monotonic() < deadline:
            try:
                connection = pymysql.connect(
                    host="127.0.0.1", port=port, user="root", password=admin,
                    connect_timeout=2, autocommit=True,
                )
                break
            except pymysql.OperationalError:
                time.sleep(0.25)
        if connection is None:
            raise RuntimeError(f"MySQL 8 未启动，请检查 {folder / 'server.log'}")
        init.unlink()

        def database(*, preview: bool = False) -> dict[str, str]:
            name = "hanasaki" if preview else "test_" + secrets.token_hex(12)
            with connection.cursor() as cursor:
                cursor.execute(f"CREATE DATABASE IF NOT EXISTS `{name}` CHARACTER SET utf8mb4")
                cursor.execute(f"GRANT ALL ON `{name}`.* TO 'hana'@'127.0.0.1'")
            return {
                "MYSQL_HOST": "127.0.0.1",
                "MYSQL_PORT": str(port),
                "MYSQL_DATABASE": name,
                "MYSQL_USER": "hana",
                "MYSQL_PASSWORD": password,
            }

        yield database
    finally:
        init.unlink(missing_ok=True)
        if connection is not None:
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SHUTDOWN")
            except pymysql.Error:
                pass
            connection.close()
        try:
            server.wait(timeout=10 if connection else 1)
        except subprocess.TimeoutExpired:
            server.terminate()
            server.wait(timeout=10)
