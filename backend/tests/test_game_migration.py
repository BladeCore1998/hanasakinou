import hashlib
import sys

import pytest
from fastapi.testclient import TestClient

from app import cli
from app.main import create_app
from tests.conftest import HEADERS
from tests.test_api import sign_in
from tests.test_games import VERSIONS, FILE
from tests.test_profiles import picture


def test_migrate_game_objects(client, bucket, tmp_path, monkeypatch):
    settings = client.app.state.settings
    legacy = settings.model_copy(update={"game_storage_backend": "local"})
    with TestClient(create_app(legacy), headers=HEADERS) as old:
        sign_in(old, admin=True)
        data = {"title": "旧版", "cover": picture(), "files": [
            dict(FILE, sha256=hashlib.sha256(b"test").hexdigest())]}
        version = old.post(VERSIONS, json=data).json()
        vid = version["version"]
        base = f"{VERSIONS}/{vid}"
        old.put(base + "/files/0", content=b"test")
        old.post(base + "/author?action=finish")
        old.post(base + "/author?action=submit")
        old.post(base + "/review", json={"action": "publish"})
        url = old.get(base + "/launch").json()["url"]
        cover = old.get(version["cover_url"]).content
        shared = old.post(base + "/details", json={"title": "新版"}).json()
    args = ["cli", "migrate-game-objects", "--database", settings.mysql_database,
            "--bucket", settings.rustfs_bucket]
    monkeypatch.setattr(sys, "argv", args)
    cli.main()
    assert not list(bucket.objects.all())
    args.append("--apply")
    source = tmp_path / vid / "0"
    source.write_bytes(b"oops")
    with pytest.raises(SystemExit, match="校验"):
        cli.main()
    source.write_bytes(b"test")
    key = f"games/builds/{vid}/0"
    bucket.put_object(Key=key, Body=b"oops")
    with pytest.raises(SystemExit, match="校验"):
        cli.main()
    assert bucket.Object(key).get()["Body"].read() == b"oops"
    assert client.get(url).content == b"test"
    bucket.Object(key).delete()
    args.append("--keep-cover-data")
    cli.main()
    assert source.read_bytes() == b"test"
    source.unlink()
    with TestClient(create_app(legacy), headers=HEADERS) as old:
        assert old.get(version["cover_url"]).content == cover
    args.remove("--keep-cover-data")
    cli.main()
    assert len(list(bucket.objects.all())) == 3
    assert client.get(url).content == b"test"
    assert client.get(version["cover_url"]).content == cover
    assert client.get(shared["cover_url"]).status_code == 404
    cover_key = next(obj.key for obj in bucket.objects.filter(Prefix=f"games/covers/{vid}/"))
    bucket.Object(cover_key).delete()
    assert client.get(version["cover_url"]).status_code == 503
    bucket.put_object(Key=cover_key, Body=cover)
    bucket.Object(key).put(Body=b"oops")
    with pytest.raises(SystemExit, match="校验"):
        cli.main()
