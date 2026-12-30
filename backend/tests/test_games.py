import asyncio
from concurrent.futures import ThreadPoolExecutor

import pytest
from alembic import command
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.services import game_files
from tests.test_api import HEADERS, sign_in
from tests.test_profiles import picture

GAMES = "/api/v1/games"
VERSIONS = GAMES + "/versions"
FILE = {"path": "index.html", "size": 4}


def publish_game(client, title):
    game = client.post(VERSIONS, json=dict(title=title, files=[FILE])).json()
    base = VERSIONS + "/" + game["version"]
    assert client.put(base + "/files/0", content=b"play").is_success
    assert client.post(base + "/author?action=finish").is_success
    assert client.post(base + "/author?action=submit").is_success
    assert client.post(base + "/review", json={"action": "publish"}).is_success
    return game


def test_achievement_keeps_the_first_unlock_per_player_and_game(client):
    sign_in(client, admin=True)
    game = publish_game(client, "花灯")
    other = publish_game(client, "花园")
    url = f"{GAMES}/{game['id']}/achievements"
    data = dict(version=game["version"], id="first_win", title="初胜", description="赢得第一局")
    assert client.get(url).json() == {"entries": []}
    first = client.post(url, json=data).json()
    assert first["newlyUnlocked"] is True
    entry = first["achievement"]
    assert entry["unlockedAt"] > 0
    assert entry == dict(id="first_win", title="初胜", description="赢得第一局", unlockedAt=entry["unlockedAt"])
    assert client.post(url, json=dict(data, title="重复")).json() == {
        "newlyUnlocked": False, "achievement": entry,
    }
    assert client.get(url).json() == {"entries": [entry]}
    assert client.get(f"{GAMES}/{other['id']}/achievements").json() == {"entries": []}
    sign_in(client, "another")
    assert client.get(url).json() == {"entries": []}
    assert client.post(url, json=data).json()["newlyUnlocked"] is True


def test_achievement_requires_current_account_and_live_version(client):
    sign_in(client, admin=True)
    game = publish_game(client, "回廊")
    url = f"{GAMES}/{game['id']}/achievements"
    base = VERSIONS + "/" + game["version"]
    data = dict(version=game["version"], id="clear", title="通关")
    stale = {"X-Hana-Account": "other"}
    assert client.get(url, headers=stale).status_code == 409
    assert client.post(url, json=data, headers=stale).status_code == 409
    for invalid in ({"account_id": 1}, {"id": "../fake"}, {"id": "a"*65}, {"title": "  "},
                    {"title": "花"*41}, {"description": "花"*121}, {"unlockedAt": 1}):
        assert client.post(url, json={**data, **invalid}).status_code == 422
    assert client.get(url).json() == {"entries": []}
    entry = client.post(url, json=data).json()["achievement"]
    assert entry["description"] == ""
    revision = client.post(base + "/details", json={"title": "新回廊"}).json()
    newer = dict(data, version=revision["version"])
    assert client.post(url, json=newer).status_code == 403
    review = VERSIONS + "/" + revision["version"] + "/review"
    assert client.post(review, json={"action": "publish"}).is_success
    assert client.post(url, json=data).status_code == 403
    assert client.post(url, json=newer).json() == {"newlyUnlocked": False, "achievement": entry}
    second = client.post(url, json=dict(newer, id="all", title="全收集")).json()["achievement"]
    assert client.get(url).json() == {"entries": [second, entry]}
    assert client.post(review, json={"action": "hide"}).is_success
    assert client.get(url).status_code == 404
    assert client.post(url, json=newer).status_code == 403
    assert client.post(base + "/review", json={"action": "publish"}).is_success
    assert client.get(url).json() == {"entries": [second, entry]}
    client.post("/api/v1/logout")
    assert client.get(url).status_code == 401
    assert client.post(url, json=data).status_code == 401


def test_achievement_simultaneous_players(client):
    from threading import Barrier

    sign_in(client, admin=True)
    game = publish_game(client, "双人赛")
    url = f"{GAMES}/{game['id']}/achievements"
    start = Barrier(2, timeout=5)

    def unlock(player):
        for i in (range(10) if player is client else reversed(range(10))):
            start.wait()
            result = player.post(url, json=dict(version=game["version"], id=f"finish_{i}", title="完赛"))
            assert result.is_success, result.text
            assert result.json()["newlyUnlocked"]

    with TestClient(client.app, headers=HEADERS) as other, ThreadPoolExecutor(max_workers=2) as pool:
        sign_in(other, "teammate")
        list(pool.map(unlock, [client, other]))


def test_achievement_limit_still_allows_retries(client):
    sign_in(client, admin=True)
    game = publish_game(client, "摘星")
    url = f"{GAMES}/{game['id']}/achievements"

    def unlock(key):
        return client.post(url, json=dict(version=game["version"], id=key, title=key))

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = [r.json() for r in pool.map(unlock, ["first", "first"])]
        assert sorted(r["newlyUnlocked"] for r in results) == [False, True]
        assert results[0]["achievement"] == results[1]["achievement"]
        for i in range(98):
            assert unlock(str(i)).is_success
        assert sorted(r.status_code for r in pool.map(unlock, ["left", "right"])) == [200, 409]
    assert not unlock("first").json()["newlyUnlocked"]
    assert len(client.get(url).json()["entries"]) == 100


def test_manage_one_card_per_game_and_stable_version_numbers(client):
    sign_in(client, admin=True)
    first = client.post(VERSIONS, json=dict(title="初版", files=[FILE])).json()
    base = VERSIONS + "/" + first["version"]
    assert first["version_number"] == 1
    client.put(base + "/files/0", content=b"play")
    client.post(base + "/author?action=finish")
    assert client.post(base + "/details", json={"title": "原名"}).json()["version_number"] == 1
    client.post(base + "/author?action=submit")
    client.post(base + "/review", json={"action": "publish"})
    second = client.post(base + "/details", json={"title": "新名"}).json()
    assert second["version_number"] == 2
    newer = VERSIONS + "/" + second["version"]
    assert client.post(newer + "/review", json={"action": "publish"}).is_success

    def check(main, other, live=True):
        page = client.get(VERSIONS + "?manage=true&page=1").json()
        assert page["total"] == 1
        card, = page["items"]
        assert card["version_number"] == main and card["live"] is live
        alternative, = card["history"]
        assert alternative["version_number"] == other
        assert alternative["title"] == ("原名" if other == 1 else "新名")
        assert "history" not in client.get(GAMES).text

    check(2, 1)
    assert client.post(base + "/review", json={"action": "publish"}).is_success
    check(1, 2)
    assert client.post(base + "/author?action=request_hide").is_success
    assert client.get(VERSIONS + "?manage=true").json()[0]["hide_request"] == ""
    assert client.post(base + "/review", json={"action": "approve_hide"}).is_success
    check(2, 1, live=False)
    assert client.delete(newer + "?state=approved").is_success
    next_build = client.post(VERSIONS, json=dict(title="新包", game_id=first["id"], files=[FILE])).json()
    assert next_build["version_number"] == 3
    assert client.post(base + "/details", json={"title": "资料"}).json()["version_number"] == 4
    card, = client.get(VERSIONS + "?manage=true").json()
    assert card["version_number"] == 1 and not card.get("history")
    assert client.post(VERSIONS, json=dict(title="原名", files=[FILE])).json()["version_number"] == 1


def test_game_pages_and_review_queues(client):
    sign_in(client, admin=True)
    ids = []
    for i in range(11):
        version = client.post(VERSIONS, json=dict(title=str(i), files=[FILE])).json()["version"]
        base = f"{VERSIONS}/{version}"
        assert client.put(base + "/files/0", content=b"play").is_success
        assert client.post(base + "/author?action=finish").is_success
        assert client.post(base + "/author?action=submit").is_success
        if i < 10:
            assert client.post(base + "/review", json={"action": "publish"}).is_success
        ids.append(version)

    for url, expected in [(GAMES + "?", ids[:10]), (VERSIONS + "?", ids), (VERSIONS + "?manage=true&", ids[:10])]:
        first = client.get(url + "page=1").json()
        last = client.get(url + "page=3").json()
        assert first["total"] == len(expected) and first["size"] == len(first["items"]) == 9
        assert first["page"] == 1 and last["page"] == 2
        assert [item["version"] for item in first["items"] + last["items"]] == expected[::-1]
    assert client.get(GAMES + "?page=0").status_code == 422
    oldest = client.get(GAMES + "?page=2").json()["items"][0]
    assert client.post(f"{GAMES}/{oldest['id']}/plays", json={"version": ids[0]}).is_success
    first = client.get(GAMES + "?sort=popular&page=1").json()
    last = client.get(GAMES + "?sort=popular&page=2").json()
    assert [row["version"] for row in first["items"] + last["items"]] == [ids[0], *ids[9:0:-1]]
    assert client.get(GAMES + "?page=1").json()["items"][0]["version"] == ids[9]
    pending = client.get(VERSIONS + "?review=true&page=1").json()
    assert pending["total"] == 1 and pending["items"][0]["version"] == ids[-1]
    sign_in(client, "other")
    assert client.get(VERSIONS + "?page=1").json()["total"] == 0
    assert client.get(VERSIONS + "?manage=true").status_code == 403
    assert client.get(VERSIONS + "?review=true").status_code == 403
    assert client.delete(base + "?state=pending").status_code == 403


def test_delete_submission_protects_live_build_and_cleans_last_scores(client, bucket):
    from sqlalchemy import select
    from sqlalchemy.orm import Session
    from app.models import Game, GameLike, GameScore

    sign_in(client, admin=True)
    game = client.post(VERSIONS, json=dict(title="原版", files=[FILE], cover=picture())).json()
    base = VERSIONS + "/" + game["version"]
    public = GAMES + "/" + game["id"]
    client.put(base + "/files/0", content=b"play")
    client.post(base + "/author?action=finish")
    client.post(base + "/author?action=submit")
    assert client.post(base + "/review", json={"action": "publish"}).is_success
    assert client.post(public + "/scores", json=dict(version=game["version"], value=7)).is_success
    assert client.put(public + "/like", json=dict(version=game["version"], liked=True)).is_success
    assert client.post(public + "/achievements", json=dict(version=game["version"], id="win", title="获胜")).is_success
    assert client.delete(base + "?state=approved").status_code == 409
    for state in ("pending", "rejected", "approved"):
        revision = client.post(base + "/details", json={"title": state}).json()
        path = VERSIONS + "/" + revision["version"]
        preview = client.get(path + "/launch").json()["url"]
        if state == "rejected":
            assert client.post(path + "/review", json={"action": "reject"}).is_success
            assert client.delete(path + "?state=pending").status_code == 409
        if state == "approved":
            assert client.post(path + "/review", json={"action": "publish"}).is_success
            assert client.post(base + "/review", json={"action": "publish"}).is_success
        assert client.delete(path + "?state=" + state).json() == {"deleted": True}
        assert client.get(preview).status_code == 404
        assert client.get(revision["cover_url"]).status_code == 404
        assert client.get(VERSIONS + "?review=true").json() == []
        assert client.get(client.get(public + "/launch").json()["url"]).content == b"play"
        assert client.get(public + "/rankings").json()["mine"]["value"] == 7
        assert client.get(public + "/launch").json()["game"]["like_count"] == 1
        assert client.get(public + "/achievements").json()["entries"][0]["id"] == "win"
    assert client.post(base + "/review", json={"action": "hide"}).is_success
    assert client.delete(base + "?state=approved").is_success
    assert client.get(VERSIONS).json() == []
    assert not list(bucket.objects.all())
    with Session(client.app.state.engine) as db:
        assert db.get(Game, game["id"]) is None
        assert db.scalar(select(GameLike).where(GameLike.game_id == game["id"])) is None
        assert db.scalar(select(GameScore).where(GameScore.game_id == game["id"])) is None


def test_history_keeps_live_and_three_reviewed_versions(client, bucket):
    sign_in(client, admin=True)
    game_id = None

    def upload(title, state):
        nonlocal game_id
        row = client.post(VERSIONS, json=dict(title=title, game_id=game_id,
                                               files=[FILE], cover=picture())).json()
        game_id = row["id"]
        base = VERSIONS + "/" + row["version"]
        assert client.put(base + "/files/0", content=b"play").is_success
        if state != "uploading":
            assert client.post(base + "/author?action=finish").is_success
        if state not in ("uploading", "draft"):
            assert client.post(base + "/author?action=submit").is_success
        if state in ("publish", "reject"):
            assert client.post(base + "/review", json={"action": state}).is_success
        return row

    live = upload("线上", "publish")
    old = upload("最旧退回", "reject")
    for state in ("uploading", "draft", "pending"):
        upload(state, state)
    for i in range(3):
        upload(str(i), "reject")
    assert {v["title"] for v in client.get(VERSIONS).json()} == {
        "线上", "0", "1", "2", "uploading", "draft", "pending"
    }
    assert client.get(GAMES).json()[0]["version"] == live["version"]
    assert client.get(old["cover_url"]).status_code == 404
    assert not any(old["version"] in obj.key for obj in bucket.objects.all())
    assert len(list(bucket.objects.all())) == 14
    # 下架后原线上版本也进入历史集合，按创建时间淘汰最旧记录。
    base = VERSIONS + "/" + live["version"]
    assert client.post(base + "/review", json={"action": "hide"}).is_success
    assert client.get(base + "/launch").status_code == 404
    assert {v["title"] for v in client.get(VERSIONS).json()} == {
        "0", "1", "2", "uploading", "draft", "pending"
    }


def test_history_rollback_shared_build_and_cleanup_retry(client, bucket, tmp_path):
    from botocore.stub import Stubber

    sign_in(client, admin=True)
    first = client.post(VERSIONS, json=dict(title="初版", files=[FILE], cover=picture())).json()
    gid, original = first["id"], first["version"]
    key = f"games/builds/{original}/0"

    def publish(vid):
        r = client.post(f"{VERSIONS}/{vid}/review", json={"action": "publish"})
        assert r.is_success and r.json()["live"]

    def submit(vid):
        base = f"{VERSIONS}/{vid}"
        assert client.put(base + "/files/0", content=b"play").is_success
        assert client.post(base + "/author?action=finish").is_success
        assert client.post(base + "/author?action=submit").is_success

    def upload(n):
        data = dict(title=f"新版{n}", files=[FILE], game_id=gid)
        vid = client.post(VERSIONS, json=data).json()["version"]
        submit(vid)
        return vid

    submit(original)
    publish(original)
    revision = client.post(f"{VERSIONS}/{original}/details", json={"title": "改名"}).json()
    shared = revision["version"]
    publish(shared)
    newer = [upload(n) for n in range(3)]
    for vid in newer:
        publish(vid)
    assert client.get(f"{VERSIONS}/{original}/launch").status_code == 404
    assert client.get(first["cover_url"]).status_code == 404
    assert client.get(revision["cover_url"]).is_success
    publish(shared)
    url = client.get(GAMES + "/" + gid + "/launch").json()["url"]
    assert client.get(url).content == b"play"
    assert len(client.get(VERSIONS).json()) == 4
    uploaded = upload(4)
    with Stubber(client.app.state.objects.client) as fault:
        fault.add_client_error("delete_object", service_error_code="ServiceUnavailable",
                               http_status_code=503)
        publish(uploaded)
        fault.assert_no_pending_responses()
    assert client.get(f"{VERSIONS}/{shared}/launch").status_code == 404
    assert bucket.Object(key).get()["Body"].read() == b"play"
    game_files.sweep_history(client.app.state.engine, tmp_path, client.app.state.objects)
    assert not any(obj.key == key or shared in obj.key for obj in bucket.objects.all())
    assert len(list(bucket.objects.all())) == 4


def test_sweep_existing_history_protects_unpublished_shared_build(client, tmp_path):
    from sqlalchemy.orm import Session
    from app.models import Game, GameVersion

    sign_in(client, admin=True)
    seed = client.post(VERSIONS, json={"title": "未完成", "files": [FILE]}).json()
    gid = seed["id"]
    # Simulate a pre-upgrade game with no live version and a pending metadata edit.
    with Session(client.app.state.engine) as db:
        assert db.get(Game, gid).published is None
        for i in range(5):
            vid = f"{i+1:032x}"
            folder = tmp_path / vid
            folder.mkdir()
            (folder / "0").write_bytes(b"play")
            db.add(GameVersion(id=vid, game_id=gid, version_number=i+2, title=f"历史{i}", description="",
                               files=[FILE], state="approved", created=i))
        shared = "f" * 32
        db.add(GameVersion(id=shared, game_id=gid, version_number=7, title="改名", description="",
                           files=[FILE], state="pending", build_id=f"{1:032x}", created=10))
        db.commit()
    game_files.sweep_history(client.app.state.engine, tmp_path, client.app.state.objects)
    assert {v["title"] for v in client.get(VERSIONS).json()} == {
        "未完成", "改名", "历史2", "历史3", "历史4"
    }
    assert not (tmp_path / f"{2:032x}").exists()
    base = f"{VERSIONS}/{shared}"
    assert client.get(client.get(base + "/launch").json()["url"]).content == b"play"
    assert client.post(base + "/author?action=withdraw").is_success
    assert client.delete(base + "?state=draft").is_success
    assert not (tmp_path / f"{1:032x}").exists()


def test_upload_queue():
    async def run():
        slots = game_files.UploadSlots(1, 2)

        async def wait_for_upload():
            async with slots.reserve():
                return "admitted"

        async with slots.reserve():
            waiting = asyncio.create_task(wait_for_upload())
            await asyncio.sleep(0)
            assert not waiting.done()
            with pytest.raises(HTTPException) as exc:
                await wait_for_upload()
            assert exc.value.status_code == 429
            assert not waiting.done()
        assert await waiting == "admitted"

        with pytest.raises(ValueError):
            async with slots.reserve():
                raise ValueError("write failed")
        assert await wait_for_upload() == "admitted"

    asyncio.run(run())


def test_upload_timeout_releases_capacity(client, tmp_path):
    client.app.state.settings.game_storage = str(tmp_path)
    sign_in(client)
    version = client.post(VERSIONS, json={"title":"排队", "files":[FILE]}).json()
    target = f"{VERSIONS}/{version['version']}/files/0?offset=0"
    slots = client.app.state.upload_slots = game_files.UploadSlots(1, 0.02)
    with client.portal.wrap_async_context_manager(slots.reserve()):
        response = client.put(target, content=b"test")
        assert response.status_code == 429
        assert response.headers["Retry-After"] == "1"
    assert client.put(target, content=b"test").status_code == 200


def test_storage_outage_preserves_resume_offset(client, bucket):
    sign_in(client)
    data = {"title": "重试", "files": [FILE]}
    vid = client.post(VERSIONS, json=data).json()["version"]
    base = f"{VERSIONS}/{vid}"
    assert client.put(base + "/files/0?offset=0", content=b"te").status_code == 200
    bucket.delete()
    assert client.put(base + "/files/0?offset=2", content=b"st").status_code == 503
    assert client.get(base + "/progress").json()[0]["offset"] == 2
    assert client.post(base + "/author?action=finish").status_code == 409
    bucket.create()
    assert client.put(base + "/files/0?offset=2", content=b"st").status_code == 200
    assert client.post(base + "/author?action=finish").status_code == 200
    assert client.delete(base + "?state=draft").status_code == 200
    assert not list(bucket.objects.all())


def test_finish_adopts_complete_local_upload_after_upgrade(client, bucket, tmp_path):
    sign_in(client)
    vid = client.post(VERSIONS, json={"title": "升级前上传", "files": [FILE]}).json()["version"]
    folder = tmp_path / vid
    folder.mkdir()
    (folder / "0").write_bytes(b"test")
    base = f"{VERSIONS}/{vid}"
    assert client.get(base + "/progress").json()[0]["complete"]
    assert client.post(base + "/author?action=finish").status_code == 200
    assert bucket.Object(f"games/builds/{vid}/0").get()["Body"].read() == b"test"
    assert client.get(client.get(base + "/launch").json()["url"]).content == b"test"


def test_game_schema_matches_models(database):
    from sqlalchemy import text
    from app.config import Settings
    from app.db import build_engine

    command.upgrade(database, "0009")
    engine = build_engine(Settings())
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO games (id) VALUES ('old')"))
        conn.execute(text("""
            INSERT INTO game_versions (id, game_id, title, description, state, created, files, reason)
            VALUES ('b','old','B','','approved',1,'[]',''), ('a','old','A','','approved',1,'[]',''),
                   ('c','old','C','','pending',2,'[]','')
        """))
    command.upgrade(database, "head")
    with engine.connect() as conn:
        assert conn.execute(text("SELECT id, version_number FROM game_versions "
                                 "WHERE game_id='old' ORDER BY id")).all() == [("a", 1), ("b", 2), ("c", 3)]
        assert conn.scalar(text("SELECT last_version_number FROM games WHERE id='old'")) == 3
        assert conn.scalar(text("SELECT play_count FROM games WHERE id='old'")) == 0
        assert conn.scalar(text("SELECT visits FROM site_stats WHERE id=1")) == 0
        assert conn.scalar(text("SELECT last_version_number FROM games WHERE id='encore'")) == 1
    engine.dispose()
    command.check(database)
    command.downgrade(database, "0005")
    command.upgrade(database, "head")


def test_catalog_and_limits(client):
    assert client.get(GAMES).json() == []
    assert client.get(GAMES + "/encore/launch").status_code == 404
    assert client.post(VERSIONS, json={"title":"A", "files":[FILE]}).status_code == 401
    sign_in(client)
    def create(*sizes):
        return client.post(VERSIONS, json={"title":"A", "files":[
            {"path": f"{i}.js" if i else "index.html", "size":size} for i, size in enumerate(sizes)
        ]})
    assert create(100_000_000).status_code == 201
    assert create(100_000_001).status_code == 422
    full_game = [100_000_000] * 5
    assert create(*full_game).status_code == 201
    assert create(*full_game, 1).status_code == 422
    for name in ("../test.js", "index.HTML", "/test.js", "x.zip", "hana-sdk.js"):
        assert client.post(VERSIONS, json={"title":"A","files":[FILE,dict(FILE,path=name)]}).status_code == 422


def test_cover_and_public_author_follow_publication(client, tmp_path, bucket):
    client.app.state.settings.game_storage = str(tmp_path)
    sign_in(client)
    client.patch("/api/v1/me", json={"nickname": "花灯作者"})
    data = {"title": "花灯", "files": [FILE], "cover": picture()}
    assert client.post(VERSIONS, json=dict(data, cover="bad")).status_code == 422
    version = client.post(VERSIONS, json=data).json()
    base = f"{VERSIONS}/{version['version']}"
    client.put(base + "/files/0", content=b"test")
    client.post(base + "/author?action=finish")
    mine, = client.get(VERSIONS).json()
    assert mine["author_nickname"] == "花灯作者"
    url = mine["cover_url"]
    cover = client.get(url)
    assert cover.headers["content-type"] == "image/webp"
    key = f"games/covers/{mine['version']}/{url.split('/')[-1]}.webp"
    assert bucket.Object(key).get()["Body"].read() == cover.content
    preview = client.get(base + "/launch").json()["url"]
    part = client.get(preview, headers={"Range": "bytes=1-2"})
    assert part.status_code == 206 and part.content == b"es"
    assert part.headers["content-range"] == "bytes 1-2/4"
    assert client.get(preview.replace(preview.split("/")[-2], "live")).status_code == 404
    client.post(base + "/author?action=submit")
    client.patch("/api/v1/me", json={"nickname": "花灯新名"})
    client.post("/api/v1/logout")
    assert client.get(url).status_code == 404
    sign_in(client, "mod", admin=True)
    pending = client.get(VERSIONS + "?review=true").json()[0]
    assert pending["author_nickname"] == "花灯新名"
    assert client.get(pending["cover_url"]).content == cover.content
    client.post(base + "/review", json={"action": "publish"})
    client.post("/api/v1/logout")
    public = client.get(GAMES).json()[0]
    assert public["author_nickname"] == "花灯新名" and "reader" not in str(public)
    assert client.get(public["cover_url"]).content == cover.content


def test_edit_details_requires_fresh_review_and_reuses_files(client, tmp_path):
    client.app.state.settings.game_storage = str(tmp_path)
    sign_in(client, "creator", admin=True)
    original = client.post(VERSIONS, json={"title": "草稿", "files": [FILE]}).json()
    base = f"{VERSIONS}/{original['version']}"
    client.put(base + "/files/0", content=b"play")
    client.post(base + "/author?action=finish")
    first = {"title": "初版", "description": "玩法", "cover": picture()}
    draft = client.post(base + "/details", json=first).json()
    assert draft["state"] == "draft" and draft["version"] == original["version"]
    client.post(base + "/author?action=submit")
    edit = {"title": "改名", "description": "新说明"}
    assert client.post(base + "/details", json=edit).status_code == 409
    live = client.post(base + "/review", json={"action": "publish"}).json()
    old_link = client.get(base + "/launch").json()["url"]
    assert client.post(base + "/details", json=dict(edit, title=" ")).status_code == 422
    pending = client.post(base + "/details", json=edit).json()
    assert pending["state"] == "pending" and pending["id"] == live["id"]
    assert not pending["live"] and pending["version"] != live["version"]
    assert client.get(pending["cover_url"]).content == client.get(live["cover_url"]).content
    assert client.get(GAMES).json()[0] == live
    update = f"{VERSIONS}/{pending['version']}"
    assert client.put(update + "/files/0", content=b"oops").status_code == 403
    assert client.get(client.get(update + "/launch").json()["url"]).content == b"play"
    client.post(update + "/review", json={"action": "reject", "reason": "请改说明"})
    assert client.get(GAMES).json()[0] == live
    revised = client.post(update + "/details", json=dict(edit, description="点击开始", cover=None)).json()
    assert revised["state"] == "pending" and not revised["reason"]
    new = f"{VERSIONS}/{revised['version']}"
    client.post(new + "/review", json={"action": "publish"})
    public = client.get(GAMES).json()[0]
    assert public["title"] == "改名" and public["description"] == "点击开始"
    assert public["cover_url"] is None
    assert client.get(old_link).status_code == 404
    assert client.get(client.get(new + "/launch").json()["url"]).content == b"play"
    client.post("/api/v1/logout")
    sign_in(client, "other")
    assert client.post(new + "/details", json=first).status_code == 403
    assert client.get(live["cover_url"]).status_code == 404


def test_new_build_can_keep_only_its_own_games_cover(client, tmp_path):
    client.app.state.settings.game_storage = str(tmp_path)
    sign_in(client)
    data = {"title": "游戏", "files": [FILE]}
    original = client.post(VERSIONS, json=dict(data, cover=picture())).json()
    base = f"{VERSIONS}/{original['version']}"
    client.put(base + "/files/0", content=b"test")
    client.post(base + "/author?action=finish")
    newer = dict(data, game_id=original["id"], previous_version=original["version"])
    assert client.post(VERSIONS, json=newer).json()["cover_url"]
    assert client.post(VERSIONS, json=dict(newer, cover=None)).json()["cover_url"] is None
    other = client.post(VERSIONS, json=data).json()
    assert client.post(VERSIONS, json=dict(newer, game_id=other["id"])).status_code == 403


def test_fixed_game_host_and_version_path(client):
    client.app.state.settings.game_domain = "test-game.hanasakinou.cn"
    origin = "https://test-game.hanasakinou.cn"
    sign_in(client, admin=True)
    draft = client.post(VERSIONS, json={"title": "独立游戏", "files": [FILE]}).json()
    vid = draft["version"]
    base = f"{VERSIONS}/{vid}"
    client.put(base + "/files/0", content=b"test")
    client.post(base + "/author?action=finish")
    client.post(base + "/author?action=submit")
    client.post(base + "/review", json={"action": "publish"})
    path = f"/play/{vid}/live/index.html"
    for endpoint in (f"/{draft['id']}/launch", f"/versions/{vid}/launch"):
        assert client.get(GAMES + endpoint).json()["url"] == origin + path
    sdk = path.replace("index.html", "hana-sdk.js")
    assert client.get(origin + sdk).status_code == 200
    assert client.get(sdk).status_code == 404
    assert client.get(origin + GAMES).status_code == 404
    assert client.get(f"https://{vid}.test-game.hanasakinou.cn" + sdk).status_code == 404
    assert client.get(origin + "/play/live/halo.js").status_code == 404


def test_game_loader_only_exposes_sizes_in_authorized_sandbox(client):
    sign_in(client, admin=True)
    extra = {"path": "data/</script>.json", "size": 2}
    item = client.post(VERSIONS, json={"title": "加载测试", "files": [FILE, extra]}).json()
    base = VERSIONS + "/" + item["version"]
    for index, content in enumerate((b"play", b"{}")):
        assert client.put(f"{base}/files/{index}", content=content).is_success
    assert client.post(base + "/author?action=finish").is_success
    entry = client.get(base + "/launch").json()["url"]
    loader = entry + "?hana-loader=1"
    response = client.get(loader)
    assert response.status_code == 200
    assert r'[["index.html",4],["data/\u003c/script>.json",2]]' in response.text
    assert "sha256" not in response.text and "rustfs" not in response.text
    assert response.headers["cache-control"] == "no-store"
    original = client.get(entry)
    assert original.content == b"play"
    assert response.headers["content-security-policy"] == original.headers["content-security-policy"]
    assert client.post(base + "/author?action=submit").is_success
    assert client.post(base + "/review", json={"action":"publish"}).is_success
    assert client.get(loader).status_code == 404
    live = client.get(GAMES + "/" + item["id"] + "/launch").json()["url"] + "?hana-loader=1"
    assert client.get(live).text == response.text
    assert client.post(base + "/review", json={"action":"hide"}).is_success
    assert client.get(live).status_code == 404


def test_local_preview_isolated_from_hosted_versions(client):
    endpoint = GAMES + "/local-preview"
    assert client.get(endpoint).status_code == 401
    sign_in(client)
    base = client.get(endpoint).json()["base"]
    assert base.startswith("http://localhost:8000/play/local/")
    assert base != client.get(endpoint).json()["base"]
    assert client.get(VERSIONS).json() == []
    path = "/index.html"
    assert client.get(base.replace("http://localhost:8000", "") + path).status_code == 404
    assert client.get("http://localhost:8000/play/local/live" + path).status_code == 404
    response = client.get(base + path)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert "allow-same-origin" not in response.headers["content-security-policy"]
    assert "HanaGame" in response.text
    assert client.get(base + "/files/index.html").status_code == 404


def test_release_sdk_and_withdrawal(client, tmp_path):
    client.app.state.settings.game_storage = str(tmp_path)
    sign_in(client)
    data = {"title":"A", "files":[FILE]}
    draft = client.post(VERSIONS, json=data).json()
    gid, vid = draft["id"], draft["version"]
    base = VERSIONS + "/" + vid
    target = base + "/files/0"
    assert client.post(base + "/author?action=finish").status_code == 409
    assert client.put(target, content=b"large").status_code == 413
    assert client.put(target, content=b"test").status_code == 200
    assert client.put(target, content=b"xxxx").status_code == 409
    assert client.post(base + "/author?action=finish").status_code == 200
    assert client.put(target, content=b"xxxx").status_code == 403
    preview = client.get(base + "/launch").json()["url"]
    assert preview.startswith(f"http://localhost:8000/play/{vid}/")
    assert client.get(f"http://localhost:8000/play/{vid}/live/index.html").status_code == 404
    assert client.get(preview).text == "test"
    assert client.get("/play/live/index.html").status_code == 404
    assert client.post(base + "/author?action=submit").status_code == 200
    def review(action):
        return client.post(base + "/review", json={"action":action})
    assert review("publish").status_code == 403
    client.post("/api/v1/logout")
    assert client.get(base + "/launch").status_code == 404
    sign_in(client, "mod", admin=True)
    assert client.post(VERSIONS, json=dict(data,game_id=gid)).status_code == 403
    assert review("publish").json()["live"]
    assert client.get(preview).status_code == 404
    public = client.get(base + "/launch").json()["url"]
    assert public == f"http://localhost:8000/play/{vid}/live/index.html"
    result = client.get(public)
    assert result.content == b"test" and "sandbox" in result.headers["Content-Security-Policy"]
    assert "allow-same-origin" not in result.headers["Content-Security-Policy"]
    assert f"http://localhost:8000/play/{vid}/live/" in result.headers["Content-Security-Policy"]
    assert result.headers["access-control-allow-origin"] == "*"
    assert "HanaGame" in client.get(public.replace("index.html", "hana-sdk.js")).text
    def score(value, kind="score", game=gid):
        return client.post(f"{GAMES}/{game}/scores", json={"version":vid,"kind":kind,"value":value})
    assert score(20).json()["best"] == 20
    assert score(10).json()["best"] == 20
    assert score(20,"speed").json()["best"] == 20
    assert score(10,"speed").json()["best"] == 10
    assert score(99,game="encore").status_code == 403
    ranks = client.get(f"{GAMES}/{gid}/rankings").json()
    assert ranks["mine"]["value"] == 20 and "mod" not in str(ranks)
    assert review("hide").status_code == 200
    assert score(30).status_code == 403
    assert client.get(public).status_code == 404
    assert client.get(GAMES).json() == []


def test_cleanup_keeps_complete_versions(client, tmp_path, bucket):
    from sqlalchemy.orm import Session
    from app.models import GameVersion
    from app.services.game_files import discard_incomplete

    client.app.state.settings.game_storage = str(tmp_path)
    sign_in(client)
    def create():
        return client.post(VERSIONS, json={"title":"A", "files":[FILE]}).json()["version"]
    old, draft = create(), create()
    for vid in (old, draft):
        assert client.put(f"{VERSIONS}/{vid}/files/0", content=b"test").status_code == 200
    assert client.post(f"{VERSIONS}/{draft}/author?action=finish").status_code == 200
    with Session(client.app.state.engine) as db:
        for vid in (old, draft):
            db.get(GameVersion, vid).created = 1
        db.commit()
        discard_incomplete(db, tmp_path, client.app.state.objects)
        assert db.get(GameVersion, old) is None and not (tmp_path / old).exists()
        assert db.get(GameVersion, draft).state == "draft"
        assert [item.key for item in bucket.objects.all()] == [f"games/builds/{draft}/0"]


def test_resume_cancel_and_no_daily_limit(client, tmp_path, bucket):
    import hashlib
    from sqlalchemy.orm import Session
    from app.models import Game

    client.app.state.settings.game_storage = str(tmp_path)
    sign_in(client)
    data = {"title": "断点", "files": [dict(FILE, sha256=hashlib.sha256(b"test").hexdigest())]}
    for _ in range(11):
        result = client.post(VERSIONS, json=data)
        assert result.status_code == 201
    game = result.json()
    vid = game["version"]
    base = f"{VERSIONS}/{vid}"
    target = base + "/files/0"
    assert len(client.get(VERSIONS).json()) == 11
    assert client.put(target + "?offset=0", content=b"te").status_code == 200
    assert client.get(base + "/progress").json()[0]["offset"] == 2
    assert client.put(target + "?offset=0", content=b"ab").status_code == 409
    assert client.put(target + "?offset=2", content=b"st").status_code == 200
    assert client.get(base + "/progress").json()[0]["complete"]
    assert bucket.Object(f"games/builds/{vid}/0").get()["Body"].read() == b"test"
    assert not (tmp_path / vid / "0").exists()
    assert client.put(target + "?offset=4", content=b"a").status_code == 413
    client.post("/api/v1/logout")
    sign_in(client, "someone")
    assert client.delete(base + "?state=uploading").status_code == 403
    assert client.get(base + "/progress").status_code == 403
    fresh = client.post(VERSIONS, json=data).json()
    other = VERSIONS + "/" + fresh["version"]
    assert client.put(other + "/files/0?offset=0", content=b"oops").status_code == 422
    assert client.put(other + "/files/0?offset=0", content=b"te").status_code == 200
    assert client.delete(other + "?state=uploading").status_code == 200
    assert client.put(other + "/files/0?offset=2", content=b"st").status_code == 404
    assert not (tmp_path / fresh["version"]).exists()
    with Session(client.app.state.engine) as db:
        assert db.get(Game, fresh["id"]) is None


def test_review_mail_and_permanent_link(client, tmp_path, monkeypatch):
    from sqlalchemy import select
    from sqlalchemy.orm import Session
    from app.models import Account
    from app.services import mail

    client.app.state.settings.game_storage = str(tmp_path)
    sign_in(client, "author", admin=True)
    with Session(client.app.state.engine) as db:
        db.scalar(select(Account).where(Account.username == "author")).email = "author@example.com"
        db.commit()
    sent = []
    monkeypatch.setattr(mail, "_send", lambda settings, msg: sent.append(msg))
    first = client.post(VERSIONS, json={"title": "原名", "files": [FILE]}).json()
    public = GAMES + "/" + first["id"] + "/launch"
    base = VERSIONS + "/" + first["version"]
    client.put(base + "/files/0", content=b"test")
    client.post(base + "/author?action=finish")
    assert client.delete(base + "?state=uploading").status_code == 409
    client.post(base + "/author?action=submit")
    assert client.delete(base + "?state=draft").status_code == 409
    assert client.post(base + "/author?action=withdraw").json()["state"] == "draft"
    assert client.post(base + "/review", json={"action": "publish"}).status_code == 409
    assert client.get(public).status_code == 404
    client.post(base + "/author?action=submit")
    client.post(base + "/review", json={"action": "publish"})
    assert client.get(public).json()["game"]["title"] == "原名"
    assert len(sent) == 1 and "审核通过" in sent[0]["Subject"]
    assert "原名" in sent[0].get_body(("plain",)).get_content()
    vid = client.post(base + "/details", json={"title": "仅改名"}).json()["version"]
    new = VERSIONS + "/" + vid
    client.post(new + "/author?action=withdraw")
    assert client.delete(new + "?state=draft").status_code == 200
    assert client.get(client.get(public).json()["url"]).content == b"test"
    vid = client.post(base + "/details", json={"title": "新名"}).json()["version"]
    new = VERSIONS + "/" + vid
    client.post(new + "/review", json={"action": "publish"})
    assert client.get(public).json()["game"]["title"] == "新名"
    assert client.get(base + "/launch?latest=true").json()["game"]["title"] == "新名"
    assert client.post(base + "/author?action=request_hide").status_code == 409
    request = new + "/author?action=request_hide"
    assert client.post(request, json={"reason": "作者说明"}).status_code == 200
    assert "作者说明" not in client.get(GAMES).text + client.get(public).text
    assert client.get(VERSIONS + "?review=true").json() == []
    assert client.get(VERSIONS + "?manage=true").json()[0]["hide_request"] == "作者说明"
    assert client.post(new + "/author?action=cancel_hide").status_code == 200
    assert client.post(new + "/review", json={"action": "approve_hide"}).status_code == 409
    assert client.get(public).status_code == 200
    assert client.post(request).status_code == 200
    assert client.post(new + "/review", json={"action": "deny_hide", "reason": "继续展示"}).status_code == 200
    assert client.get(public).status_code == 200
    assert client.post(request).status_code == 200
    assert client.post(new + "/review", json={"action": "approve_hide"}).status_code == 200
    assert client.get(public).status_code == 404
    assert len(sent) == 4 and all(m["To"] == "author@example.com" for m in sent)
    assert "继续展示" in sent[2].get_body(("plain",)).get_content()
    assert "下架申请已通过" in sent[3]["Subject"]
    assert client.get(GAMES + "/notices").status_code == 404
    assert client.post(GAMES + "/notices/read?through=1").status_code == 404


def test_review_without_address_and_failed_delivery(client, tmp_path, monkeypatch, caplog):
    from sqlalchemy import select
    from sqlalchemy.orm import Session
    from app.models import Account
    from app.services import mail

    client.app.state.settings.game_storage = str(tmp_path)
    sign_in(client, "legacy", admin=True)
    sent = []
    send_review = mail.send_review
    monkeypatch.setattr(mail, "send_review", lambda *args: sent.append(args))
    item = client.post(VERSIONS, json={"title": "旧账号", "files": [FILE]}).json()
    base = VERSIONS + "/" + item["version"]
    client.put(base + "/files/0", content=b"test")
    client.post(base + "/author?action=finish")
    client.post(base + "/author?action=submit")
    assert client.post(base + "/review", json={"action":"publish"}).status_code == 200
    assert sent == []
    with Session(client.app.state.engine) as db:
        db.scalar(select(Account).where(Account.username == "legacy")).email = "legacy@example.com"
        db.commit()
    monkeypatch.setattr(mail, "send_review", send_review)
    client.app.state.settings.smtp_host = ""
    assert client.post(base + "/review", json={"action":"hide"}).status_code == 200
    assert client.get(GAMES + "/" + item["id"] + "/launch").status_code == 404
    assert "game_review_mail_failed" in caplog.text
    assert "legacy@example.com" not in caplog.text
