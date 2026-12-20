from concurrent.futures import ThreadPoolExecutor

from tests.test_api import API, sign_in
from tests.test_games import GAMES, VERSIONS, publish_game


def test_likes_are_per_account_and_follow_the_game(client):
    sign_in(client, admin=True)
    game = publish_game(client, "秋千")
    base = f"{GAMES}/{game['id']}"
    version = f"{VERSIONS}/{game['version']}"
    payload = {"version": game["version"]}

    def like(value, **kwargs):
        return client.put(base + "/like", json={**payload, "liked": value}, **kwargs)

    def current():
        return client.get(base + "/launch").json()["game"]

    assert current()["play_count"] == 0
    assert like(True, headers={"X-Hana-Account": "other"}).status_code == 409
    assert like(1).status_code == 422
    for _ in range(2):
        assert like(True).json() == {"liked": True, "like_count": 1}
    assert current()["liked"] is True
    assert client.get(GAMES).json()[0]["liked"] is True
    assert client.post(base + "/plays", json=payload).json() == {"play_count": 1}
    newer = client.post(version + "/details", json={"title": "花间秋千"}).json()
    revision = f"{VERSIONS}/{newer['version']}"
    assert client.post(base + "/plays", json={"version": newer["version"]}).status_code == 403
    assert client.post(revision + "/review", json={"action": "publish"}).is_success
    assert like(False).status_code == 403
    assert client.post(base + "/plays", json=payload).status_code == 403
    assert current()["liked"] is True and current()["play_count"] == 1
    payload["version"] = newer["version"]
    assert client.post(revision + "/review", json={"action": "hide"}).is_success
    assert like(False).status_code == 403
    assert client.post(base + "/plays", json=payload).status_code == 403
    assert client.post(revision + "/review", json={"action": "publish"}).is_success
    assert client.post(API + "/logout").is_success
    assert like(True).status_code == 401
    assert current()["liked"] is False and current()["like_count"] == 1
    assert client.post(base + "/plays", json=payload).json() == {"play_count": 2}

    sign_in(client, "another")
    assert client.get(GAMES).json()[0]["liked"] is False
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(like, [True] * 4))
    assert all(r.json() == {"liked": True, "like_count": 2} for r in results)
    for _ in range(2):
        assert like(False).json() == {"liked": False, "like_count": 1}
    assert current()["liked"] is False


def test_concurrent_plays_and_sort(client):
    sign_in(client, admin=True)
    older = publish_game(client, "星光")
    newer = publish_game(client, "花火")
    url = f"{GAMES}/{older['id']}"
    payload = {"version": older["version"]}
    assert client.get(GAMES + "?sort=latest").json()[0]["id"] == newer["id"]
    assert client.get(GAMES + "?sort=popular").json()[0]["id"] == newer["id"]
    assert client.get(GAMES + "?sort=unknown").status_code == 422
    assert client.put(url + "/like", json={**payload, "liked": True}).is_success
    assert client.get(GAMES + "?sort=popular").json()[0]["id"] == older["id"]
    assert client.post(API + "/logout").is_success
    assert client.get(url + "/launch").json()["game"]["play_count"] == 0

    def play(_):
        return client.post(f"{GAMES}/{newer['id']}/plays", json={"version": newer["version"]}).json()["play_count"]

    with ThreadPoolExecutor(max_workers=5) as pool:
        assert sorted(pool.map(play, range(10))) == list(range(1, 11))
    popular = client.get(GAMES + "?sort=popular&page=1").json()["items"]
    assert [row["play_count"] for row in popular] == [10, 0]
    assert [row["like_count"] for row in popular] == [0, 1]
