"""生成测试配置。仅 init 子命令会在现有公共容器中创建资源。"""

import argparse
import re
import secrets
import subprocess
from pathlib import Path

DOCKER = Path(__file__).resolve().parent
BACKEND = DOCKER.parent / "backend"
TARGETS = {
    "MYSQL_DATABASE": "hanasaki_test",
    "MYSQL_USER": "hana_test",
    "REDIS_DB": "1",
    "RUSTFS_BUCKET": "hanasaki-test",
}


def prepare():
    # 保留原始引号和转义。测试环境单独配置腾讯云密钥。
    shared = {
        "TZ", "MYSQL_HOST", "MYSQL_PORT", "MYSQL_CHARSET", "REDIS_HOST",
        "REDIS_PORT", "REDIS_PASSWORD", "RUSTFS_ENDPOINT", "RUSTFS_REGION",
        "SECURE_COOKIE", "DOCS", "SMTP_HOST", "SMTP_PORT", "SMTP_SECURITY",
        "SMTP_USER", "SMTP_PASSWORD", "MAIL_FROM", "MAIL_PROVIDER", "SES_REGION",
        "SES_CODE_TEMPLATE_ID", "SES_REVIEW_TEMPLATE_ID",
        "GAME_UPLOAD_CONCURRENCY", "GAME_UPLOAD_WAIT_SECONDS",
    }
    password = secrets.token_hex(24)
    configs = {}
    for folder in (DOCKER, BACKEND):
        source = folder / ".env"
        if folder == BACKEND and not source.exists():
            continue
        dest = folder / ".env.test"
        if dest.exists():
            raise SystemExit(f"已存在 {dest}，不会覆盖或重置测试密码")
        keys = shared | ({"IMAGE_TAG", "RUSTFS_PORT"} if folder == DOCKER else {"MYSQL_BIN"})
        lines = source.read_text(encoding="utf-8-sig").splitlines()
        config = [line for line in lines if line.partition("=")[0] in keys]
        config.extend(f"{key}={value}" for key, value in TARGETS.items())
        config.append(f"MYSQL_PASSWORD={password}")
        if folder == DOCKER:
            config.extend([
                "COMPOSE_PROJECT_NAME=hanasakinou-test",
                "API_HOST_PORT=8001", "FRONT_HOST_PORT=3001",
                "GAME_DOMAIN=localhost:8001", "MAINTENANCE=false",
                "RUSTFS_APP_ACCESS_KEY=", "RUSTFS_APP_SECRET_KEY=",
            ])
        else:
            config.extend([
                "GAME_DOMAIN=localhost:8000", "GAME_STORAGE=.local-preview/test-game-files",
                "RUSTFS_ACCESS_KEY=", "RUSTFS_SECRET_KEY=",
            ])
        configs[dest] = "\n".join(config) + "\n"

    for dest, content in configs.items():
        dest.touch(mode=0o600, exist_ok=False)
        dest.write_text(content, encoding="utf-8")
        print(f"已生成 {dest}")


def common(service, command, stdin=""):
    subprocess.run(
        ["docker", "compose", "--env-file", ".env", "-f", "docker-compose.common.yml",
         "exec", "-T", service, "sh", "-ec", command],
        cwd=DOCKER, input=stdin.encode(), check=True,
    )


def init():
    lines = (DOCKER / ".env.test").read_text(encoding="utf-8").splitlines()
    env = dict(line.split("=", 1) for line in lines if "=" in line)
    password = env.get("MYSQL_PASSWORD", "")
    if not TARGETS.items() <= env.items() or not re.fullmatch("[0-9a-f]{48}", password):
        raise SystemExit("测试目标或密码格式不符，已停止初始化")

    common("redis", """
        if [ -z "$REDISCLI_AUTH" ]; then unset REDISCLI_AUTH; fi
        redis-cli -p "$REDIS_PORT" SELECT 1 | grep -qx OK
    """)
    # GRANT 的库名中下划线是通配符，需要转义。密码只经标准输入传递。
    common("mysql", 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot', rf"""
        CREATE DATABASE IF NOT EXISTS `hanasaki_test` CHARACTER SET utf8mb4;
        CREATE USER IF NOT EXISTS 'hana_test'@'%' IDENTIFIED BY '{password}';
        GRANT ALL ON `hanasaki\_test`.* TO 'hana_test'@'%';
    """)
    common("mysql", """
        read -r MYSQL_PWD
        export MYSQL_PWD
        mysql -uhana_test hanasaki_test -e 'SELECT DATABASE()'
    """, password + "\n")
    common("rustfs", """
        key=$(jq -rn 'env.RUSTFS_ACCESS_KEY | @uri')
        secret=$(jq -rn 'env.RUSTFS_SECRET_KEY | @uri')
        export RC_HOST_test="http://$key:$secret@${RUSTFS_BOOTSTRAP_ENDPOINT#http://}"
        rc bucket create test/hanasaki-test --ignore-existing
        rc bucket public-access-block set test/hanasaki-test /etc/rustfs/bootstrap/public-access-block.json
    """)
    print("已初始化 hanasaki_test、hanasaki-test，并检查 Redis 1 库")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("prepare", "init"))
    args = parser.parse_args()
    if args.action == "prepare":
        prepare()
    else:
        init()
