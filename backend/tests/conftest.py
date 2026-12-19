import os
from pathlib import Path
from tempfile import TemporaryDirectory

import pytest
import boto3
from moto import mock_aws
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.cli import seed
from app.config import Settings
from app.main import create_app
from dev.mysql import local_mysql

API = "/api/v1"
HEADERS = {"X-Hana-Client": "web"}


@pytest.fixture(scope="session")
def mysql_server():
    with TemporaryDirectory() as tmp, local_mysql(Path(tmp)) as database:
        yield database


@pytest.fixture
def database(mysql_server, monkeypatch):
    for key in list(os.environ):
        if key.lower() in Settings.model_fields:
            monkeypatch.delenv(key)
    for key, value in mysql_server().items():
        monkeypatch.setenv(key, value)
    monkeypatch.setattr(
        Settings, "model_config", {**Settings.model_config, "env_file": None}
    )
    return Config("alembic.ini")


@pytest.fixture
def bucket(database, monkeypatch):
    with mock_aws():
        monkeypatch.setenv("RUSTFS_ENDPOINT", "https://s3.amazonaws.com")
        monkeypatch.setenv("RUSTFS_BUCKET", "games-test")
        monkeypatch.setenv("RUSTFS_ACCESS_KEY", "testing")
        monkeypatch.setenv("RUSTFS_SECRET_KEY", "testing")
        storage = boto3.resource("s3", region_name="us-east-1").Bucket("games-test")
        storage.create()
        yield storage


@pytest.fixture
def client(database, bucket, tmp_path, monkeypatch):
    monkeypatch.setenv("GAME_STORAGE", str(tmp_path))
    command.upgrade(database, "head")
    with TestClient(create_app(), headers=HEADERS) as client:
        with Session(client.app.state.engine) as db:
            seed(db)
            seed(db)
        yield client
