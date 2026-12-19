import hashlib
import sys

import pytest
from botocore.stub import Stubber
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import cli
from app.models import Account, Song
from app.services.images import thumbnail
from app.services.uploads import discard_previous
from tests.test_api import API, SONG, sign_in
from tests.test_profiles import ME, picture
from tests.test_publishing import SONGS


def keys(bucket):
    return {obj.key for obj in bucket.objects.all()}


def test_image_lifecycle(client, bucket):
    sign_in(client, admin=True)
    profile = {"nickname": "花", "avatar": picture()}
    first = client.patch(ME, json=profile).json()["avatar_url"]
    assert client.post(SONGS, json=SONG | {"upload": picture()}).status_code == 201
    with Session(client.app.state.engine) as db:
        user = db.scalar(select(Account))
        song = db.get(Song, SONG["id"])
        assert user.avatar_data is None and song.cover_data is None
        avatar = f"users/avatars/{user.id}/{user.avatar_hash}.webp"
        cover = f"songs/covers/{song.id}/{song.cover_hash}.webp"
        url = f"{API}/songs/{song.id}/cover/{song.cover_hash}"
        discard_previous(db.get_bind(), client.app.state.objects, Song, song.id, song.cover_hash)
    assert keys(bucket) == {avatar, cover}
    for key, path in [(avatar, first), (cover, url)]:
        response = bucket.Object(key).get()
        assert response["ContentType"] == "image/webp"
        assert response["Body"].read() == client.get(path).content
    second = client.patch(ME, json=profile | {"avatar": picture("blue")}).json()["avatar_url"]
    assert second != first and client.get(first).status_code == 404
    assert avatar not in keys(bucket)
    assert client.patch(ME, json=profile | {"avatar": None}).is_success
    assert keys(bucket) == {cover}
    path = SONGS + "/" + SONG["id"]
    original = next(s for s in client.get(SONGS).json()["songs"] if s["id"] == SONG["id"])
    edit = SONG | {"upload": picture("blue")}
    assert client.post(SONGS, json=edit).status_code == 409
    assert keys(bucket) == {cover}
    assert client.put(path, json=edit | {"original": original}).is_success
    assert len(keys(bucket)) == 1 and cover not in keys(bucket)
    assert client.get(url).status_code == 404
    assert client.delete(path).is_success
    assert not keys(bucket)


def test_import_archives_only_confirmed_csv_and_reclaims_cover(client, bucket):
    sign_in(client, admin=True)
    assert client.post(SONGS, json=SONG | {"upload": picture()}).is_success
    original = keys(bucket)
    csv = ("歌曲编号,标题,歌手,语言,发行编号\n"
           "new-song,花,歌手,中文,abdee92a-93a4-4b88-b277-2e48355c76a7")
    url = SONGS + "/import"
    assert client.post(url, json={"content": csv}).is_success
    data = {"content": csv, "preview": False}
    assert client.post(url, json=data).status_code == 409
    assert keys(bucket) == original
    assert client.post(url, json=data | {"overwrite": True}).is_success
    key = f"songs/imports/{hashlib.sha256(csv.encode()).hexdigest()}.csv"
    assert keys(bucket) == {key}
    assert bucket.Object(key).get()["Body"].read() == csv.encode()


def test_storage_outage_preserves_existing_data(client, bucket):
    sign_in(client, admin=True)
    profile = client.patch(ME, json={"nickname": "花", "avatar": picture()}).json()
    before = keys(bucket)
    with Stubber(client.app.state.objects.client) as fault:
        for method in ["put_object", "put_object", "put_object", "get_object"]:
            fault.add_client_error(method, service_error_code="ServiceUnavailable",
                                   http_status_code=503)
        assert client.patch(ME, json={"nickname": "新", "avatar": picture("blue")}).status_code == 503
        assert client.post(SONGS, json=SONG | {"upload": picture()}).status_code == 503
        assert client.post(SONGS + "/import", json={
            "content": "标题,歌手,语言\n歌,歌手,中文", "preview": False,
        }).status_code == 503
        assert client.get(profile["avatar_url"]).status_code == 503
        fault.assert_no_pending_responses()
    assert keys(bucket) == before and client.get(ME).json() == profile
    assert client.get(profile["avatar_url"]).is_success
    assert len(client.get(SONGS).json()["songs"]) == 4


def test_migrate_legacy_images(client, bucket, monkeypatch):
    sign_in(client, admin=True)
    image = thumbnail(picture())
    digest = hashlib.sha256(image).hexdigest()
    engine = client.app.state.engine
    with Session(engine) as db, db.begin():
        song = db.get(Song, "summer")
        user = db.scalar(select(Account))
        song.cover_hash = user.avatar_hash = digest
        song.cover_data = user.avatar_data = image
        avatar = f"users/avatars/{user.id}/{digest}.webp"
    urls = [f"{API}/songs/summer/cover/{digest}", client.get(ME).json()["avatar_url"]]
    settings = client.app.state.settings
    args = ["cli", "migrate-images", "--database", settings.mysql_database,
            "--bucket", settings.rustfs_bucket]
    monkeypatch.setattr(sys, "argv", args)
    cli.main()
    assert not keys(bucket)
    cover = f"songs/covers/summer/{digest}.webp"
    bucket.put_object(Key=cover, Body=b"bad")
    args.append("--apply")
    with pytest.raises(SystemExit, match="校验"):
        cli.main()
    assert bucket.Object(cover).get()["Body"].read() == b"bad"
    assert all(client.get(url).content == image for url in urls)
    bucket.Object(cover).delete()
    args.append("--keep-data")
    cli.main()
    assert keys(bucket) == {cover, avatar}
    with Session(engine) as db:
        assert db.get(Song, "summer").cover_data == db.scalar(select(Account.avatar_data)) == image
    args.pop()
    cli.main()
    cli.main()
    with Session(engine) as db:
        assert db.get(Song, "summer").cover_data is None
        assert db.scalar(select(Account.avatar_data)) is None
    assert all(client.get(url).content == image for url in urls)
