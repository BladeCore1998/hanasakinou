from unittest.mock import Mock

import pytest
from alembic import command
from sqlalchemy.exc import OperationalError

from app import db
from app.config import Settings


def test_service_settings_from_env(database, monkeypatch):
    values = {
        "MYSQL_HOST": "db.internal",
        "MYSQL_PORT": "3307",
        "MYSQL_USER": "web",
        "MYSQL_PASSWORD": "test@:/?#",
        "MYSQL_DATABASE": "custom_db",
        "MYSQL_CHARSET": "utf8mb4",
        "REDIS_HOST": "cache.internal",
        "REDIS_PORT": "6380",
        "REDIS_DB": "3",
        "REDIS_PASSWORD": "cache-secret",
        "RUSTFS_ENDPOINT": "https://storage.example.com",
        "RUSTFS_REGION": "custom-region",
        "RUSTFS_BUCKET": "custom-bucket",
        "RUSTFS_ACCESS_KEY": "application-key",
        "RUSTFS_SECRET_KEY": "application-secret",
    }
    for key, value in values.items():
        monkeypatch.setenv(key, value)

    settings = Settings()
    url = settings.url
    assert (url.host, url.port, url.username) == ("db.internal", 3307, "web")
    assert url.password == values["MYSQL_PASSWORD"]
    assert url.database == "custom_db" and url.query["charset"] == "utf8mb4"
    assert (settings.redis_host, settings.redis_port, settings.redis_db) == (
        "cache.internal", 6380, 3
    )
    assert settings.redis_password.get_secret_value() == values["REDIS_PASSWORD"]
    assert settings.rustfs_endpoint == values["RUSTFS_ENDPOINT"]
    assert settings.rustfs_region == values["RUSTFS_REGION"]
    assert settings.rustfs_bucket == values["RUSTFS_BUCKET"]
    assert settings.rustfs_access_key.get_secret_value() == values["RUSTFS_ACCESS_KEY"]
    assert settings.rustfs_secret_key.get_secret_value() == values["RUSTFS_SECRET_KEY"]

    monkeypatch.setenv("MYSQL_PASSWORD", "")
    with pytest.raises(ValueError, match="MYSQL_PASSWORD"):
        _ = Settings().url


def test_mysql_target_and_cold_start(database, monkeypatch):
    # 模拟首次拒绝连接，重试后在独立 MySQL 8 实例执行真实迁移。
    local = db.build_engine(Settings())
    assert local.url.drivername == "mysql+pymysql"
    engine = Mock()
    engine.dialect.name = "mysql"
    engine.connect.side_effect = [
        OperationalError(None, None, Exception(2003, "connection refused")),
        local.connect(),
    ]
    monkeypatch.setattr(db, "build_engine", lambda settings: engine)
    monkeypatch.setattr("time.sleep", lambda seconds: None)
    try:
        command.upgrade(database, "head")
        assert engine.connect.call_count == 2
    finally:
        local.dispose()


def test_mysql_invalid_password_fails_immediately(database, monkeypatch):
    engine = Mock()
    engine.dialect.name = "mysql"
    error = OperationalError(None, None, Exception(1045, "access denied"))
    engine.connect.side_effect = [error]
    monkeypatch.setattr(db, "build_engine", lambda settings: engine)
    with pytest.raises(OperationalError, match="access denied"):
        command.upgrade(database, "head")
    engine.connect.assert_called_once()
