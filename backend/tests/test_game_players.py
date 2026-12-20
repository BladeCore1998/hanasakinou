import base64
from concurrent.futures import ThreadPoolExecutor

from alembic import command

from tests.test_api import sign_in
from tests.test_games import GAMES, VERSIONS, publish_game
from tests.test_profiles import picture


def test_cloud_save_conflicts_and_shared_versions(client):
    sign_in(client, admin=True)
    game = publish_game(client, "云间")
    url = f"{GAMES}/{game['id']}/cloud"
    version = game["version"]
    empty = {"value": None, "revision": 0, "updatedAt": None}
    assert client.get(url, params={"version": version}).json() == empty
    data = dict(version=version, revision=0, value={"stage": 5, "items": ["花", False, None]})
    assert client.put(url, json=dict(data, value="花" * 22000)).status_code == 413
    assert client.put(url, json=dict(data, account_id=1)).status_code == 422
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: client.put(url, json=data), range(2)))
    assert sorted(r.status_code for r in responses) == [200, 409]
    saved = client.get(url, params={"version": version}).json()
    assert saved["revision"] == 1 and saved["value"] == data["value"] and saved["updatedAt"] > 0
    new = client.post(f"{VERSIONS}/{version}/details", json={"title": "云端"}).json()["version"]
    assert client.post(f"{VERSIONS}/{new}/review", json={"action": "publish"}).is_success
    assert client.get(url, params={"version": new}).json() == saved
    assert client.put(url, json=dict(data, revision=1)).status_code == 403
    assert client.put(url, json=dict(data, version=new, revision=1, value=False)).json()["revision"] == 2
    assert client.get(url, params={"version": new}).json()["value"] is False
    sign_in(client, "someone")
    assert client.get(url, params={"version": new}).json() == empty


def test_game_stats_and_time(client, monkeypatch):
    sign_in(client, admin=True)
    game = publish_game(client, "收集")
    url = f"{GAMES}/{game['id']}"
    params = dict(version=game["version"])
    assert client.get(url + "/stats", params=params).json() == {"stats": {}, "seconds": 0, "cloudUpdatedAt": None}
    saved = client.put(url + "/cloud", json=dict(params, revision=0, value=[1])).json()

    def add(value):
        return client.post(url + "/stats", json=dict(params, key="coins", value=value))

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert all(result.is_success for result in pool.map(add, [2, 5]))
    assert add(1).json() == {"value": 8}
    for value in [True, 1.1, 0, -1, 2**31]:
        assert add(value).status_code == 422
    assert client.post(url + "/stats", json=dict(params, key="__proto__", value=1)).status_code == 422
    now = 500
    monkeypatch.setattr("app.api.v1.game_players.time", lambda: now)

    def pulse(action, session="a"):
        data = dict(params, session=session*32, action=action)
        return client.post(url + "/play-time", json=data).json()["seconds"]

    assert pulse("start") == 0
    now += 12
    assert pulse("tick") == 12
    assert pulse("tick") == 12
    now += 3
    assert pulse("stop") == 15
    now += 200
    assert pulse("start", "b") == 15
    now += 4
    assert pulse("stop", "a") == 15
    assert pulse("tick", "b") == 19
    now += 120
    assert pulse("tick", "b") == 19
    assert pulse("stop", "b") == 19
    assert pulse("tick", "a") == 19
    now += 5
    assert pulse("stop", "a") == 24
    assert client.get(url + "/stats", params=params).json() == {
        "stats": {"coins": 8}, "seconds": 24, "cloudUpdatedAt": saved["updatedAt"],
    }
    assert client.get(url + "/cloud", params=params).json()["value"] == [1]


def test_achievement_progress_never_regresses_or_unlocks_twice(client):
    sign_in(client, admin=True)
    game = publish_game(client, "点灯")
    url = f"{GAMES}/{game['id']}/achievements"
    data = dict(version=game["version"], id="light", title="点亮花灯", description="集齐十盏")
    for invalid in (-1, 101, 1.1, True):
        assert client.post(url, json=dict(data, progress=invalid)).status_code == 422
    entry = dict(id="light", title="点亮花灯", description="集齐十盏", progress=40)
    for value in (40, 0, 30):
        assert client.post(url, json=dict(data, progress=value)).json() == {
            "newlyUnlocked": False, "achievement": entry,
        }
    assert client.get(url).json() == {"entries": [], "inProgress": [entry]}
    finish = client.post(url, json=dict(data, progress=100)).json()
    assert finish["newlyUnlocked"] and finish["achievement"]["unlockedAt"] > 0
    assert client.post(url, json=dict(data, progress=30)).json() == dict(finish, newlyUnlocked=False)
    assert client.get(url).json() == {"entries": [finish["achievement"]]}


def test_game_profile_does_not_expose_account_identifiers(client):
    sign_in(client, admin=True)
    game = publish_game(client, "头像")
    url = f"{GAMES}/{game['id']}/profile"
    params = dict(version=game["version"])
    client.patch("/api/v1/me", json={"nickname": "花友"})
    assert client.get(url, params=params).json() == {"nickname": "花友", "avatar": None}
    profile = client.patch("/api/v1/me", json={"nickname": "花友", "avatar": picture()}).json()
    webp = base64.b64encode(client.get(profile["avatar_url"]).content).decode()
    assert client.get(url, params=params).json() == {"nickname": "花友", "avatar": "data:image/webp;base64," + webp}


def test_ranking_avatars_are_public_only_by_choice_and_scoped_to_game_and_picture(client):
    sign_in(client, admin=True)
    game = publish_game(client, "头像榜")
    other = publish_game(client, "其他榜")
    url = f"{GAMES}/{game['id']}"
    settings = url + "/ranking-avatar"
    version = {"version": game["version"]}
    for kind in ("score", "speed"):
        assert client.post(url + "/scores", json=dict(version, kind=kind, value=10, nickname="雪花")).is_success
    def board(kind="score"):
        return client.get(url + "/rankings", params={"kind": kind}).json()

    default = board()["mine"]["avatar"]
    assert default.startswith("/xiaohuanong/") and default.endswith(".webp")
    profile = client.patch("/api/v1/me", json={"nickname": "花友", "avatar": picture()}).json()
    assert board()["mine"]["avatar"] == default
    assert client.put(settings, json=dict(version="0"*32, shared=True)).status_code == 403
    assert client.put(settings, json=dict(version, shared=True)).is_success
    ranks = board()
    avatar = ranks["mine"]["avatar"]
    assert ranks["avatarShared"] and avatar.startswith(url + "/ranking-avatar/")
    assert board("speed")["mine"]["avatar"] == avatar
    assert "花友" not in str(ranks) and "/users/" not in str(ranks)
    assert client.get(avatar).content == client.get(profile["avatar_url"]).content
    assert client.get(avatar.replace(game["id"], other["id"])).status_code == 404
    assert client.put(settings, json=dict(version, shared=False)).is_success
    assert client.get(avatar).status_code == 404 and board()["mine"]["avatar"] == default
    assert client.put(settings, json=dict(version, shared=True)).is_success
    link = board()["mine"]["avatar"]
    assert link != avatar
    client.patch("/api/v1/me", json={"nickname": "花友", "avatar": picture("pink")})
    assert client.get(link).status_code == 404
    assert not board()["avatarShared"]
    assert client.put(settings, json=dict(version, shared=True)).is_success
    link = board()["mine"]["avatar"]
    client.post("/api/v1/logout")
    assert client.get(link).status_code == 200
    assert board()["entries"][0]["avatar"] == link and board()["mine"] is None
    assert client.put(settings, json=dict(version, shared=False)).status_code == 401


def test_player_data_requires_live_game_and_matching_session(client):
    sign_in(client, admin=True)
    game = publish_game(client, "琴音")
    url = f"{GAMES}/{game['id']}"
    params = {"version": game["version"]}

    def check(status, headers=None):
        for name in ("/profile", "/cloud", "/stats"):
            assert client.get(url + name, params=params, headers=headers).status_code == status
        for method, name, body in (
            (client.put, "/cloud", dict(value=None, revision=0)),
            (client.post, "/stats", dict(key="stars", value=1)),
            (client.post, "/play-time", dict(action="start", session="a"*32)),
            (client.post, "/achievements", dict(id="stars", title="星光", progress=25)),
        ):
            assert method(url + name, json={**params, **body}, headers=headers).status_code == status

    check(409, {"X-Hana-Account": "another"})
    assert client.post(f"{VERSIONS}/{game['version']}/review", json={"action": "hide"}).is_success
    check(403)
    client.post("/api/v1/logout")
    check(401)


def test_achievement_migration_preserves_previous_unlocks(client, database):
    sign_in(client, admin=True)
    game = publish_game(client, "升级")
    url = f"{GAMES}/{game['id']}/achievements"
    data = dict(version=game["version"], id="win", title="胜利")
    unlocked = client.post(url, json=data).json()["achievement"]
    assert client.post(url, json=dict(data, id="pending", progress=20)).is_success
    command.downgrade(database, "0011")
    command.upgrade(database, "head")
    assert client.get(url).json() == {"entries": [unlocked]}
    assert client.post(url, json=dict(data, progress=80)).json() == {
        "newlyUnlocked": False, "achievement": unlocked,
    }
