from concurrent.futures import ThreadPoolExecutor

from sqlalchemy.orm import Session

from app.models import Account, EncoreRound
from app.services import encore
from tests.conftest import API
from tests.test_api import sign_in

GAME = API + "/games/encore/"
START, END, BOARD = GAME+"start", GAME+"settle", GAME+"rankings"


def test_guest_cannot_submit_either_ranking(client):
    data = {"id": "0" * 32, "moves": [[0, 180], [120, 180]], "ticks": 240}
    for checkpoint in (False, True):
        response = client.post(END, json=data | {"checkpoint": checkpoint})
        assert response.status_code == 401
    for kind in ("score", "speed"):
        board = client.get(BOARD + "?kind=" + kind).json()
        assert board["entries"] == [] and board["mine"] is None


def test_ranked_game(client, monkeypatch):
    assert client.get(BOARD).json()["entries"] == []
    assert client.post(START).status_code == 401
    sign_in(client)
    assert client.post(START, json={"nickname": "me@test.com"}).status_code == 422
    game = client.post(START, json={"nickname": "雪团子"}).json()
    finish = {"id": game["id"], "moves": [[0,180],[120,180]], "ticks": 240}
    assert client.post(END, json=finish).status_code == 422
    t = encore.now()
    monkeypatch.setattr(encore, "now", lambda: t+3000)
    for bad in (dict(score=123), dict(moves=[[0,180],[5,180]]), dict(moves=[[0,0]]),
                dict(moves=[[2,180]]), dict(checkpoint=True), dict(moves=[[0,180.2]])):
        assert client.post(END, json=finish | bad).status_code == 422
    for _ in range(2):
        assert client.post(END, json=finish).json() == {"score":10, "speed": None}
    assert client.post(END, json=finish | {"ticks":230}).status_code == 409
    result = client.get(BOARD).json()
    assert result["album"] == 3
    assert result["mine"] == result["entries"][0]
    assert result["mine"]["name"] == "雪团子" and result["mine"]["value"] == 10
    assert client.get(BOARD+"?kind=speed").json()["entries"] == []
    client.headers["X-Hana-Account"] = "other"
    assert client.post(END, json=finish).status_code == 409
    sign_in(client,"another")
    assert client.post(END, json=finish).status_code == 404
    client.post(API+"/logout")
    guest = client.get(BOARD)
    assert "reader" not in guest.text and "account_id" not in guest.text
    assert guest.json()["mine"] is None and not guest.json()["album"]


def test_first_encore_and_final(client,monkeypatch):
    sign_in(client)
    monkeypatch.setattr(encore,"SEQUENCE",[8,8,1,1])
    start = client.post(START).json()
    t = encore.now()
    monkeypatch.setattr(encore,"now",lambda:t+9000)
    data = {"id":start["id"], "moves":[[0,180],[140,180]], "ticks":280}
    result = client.post(END,json=data | {"checkpoint":True}).json()
    assert 140 < result["speed"] < 280
    assert client.get(BOARD).json()["entries"] == []
    assert client.get(BOARD+"?kind=speed").json()["mine"]["value"] == result["speed"]
    assert client.post(END,json=data | {"moves":[[0,170],[140,170]]}).status_code == 409
    data["moves"] += [[280,40],[430,40]]
    data["ticks"] = 600
    assert client.post(END,json=data).json() == {"score":1290,"speed":result["speed"]}
    assert client.get(BOARD).json()["mine"]["value"] == 1290


def test_personal_best_outside_top_50(client):
    sign_in(client)
    with Session(client.app.state.engine) as db:
        player = db.query(Account).filter_by(username="reader").one()
        player.encore_name = "铃兰"
        for i in range(53):
            a = player if i < 2 else Account(username=f"player{i}",password_hash="unused",encore_name=f"测试{i}")
            db.add(a)
            db.flush()
            db.add(EncoreRound(id=f"{i:032x}",account_id=a.id,started=1,finished=i+10,
                               score=100+i*10,tier=3,speed=1000+i,reached=i+5,version=1))
        db.commit()
    board = client.get(BOARD).json()
    assert len(board["entries"]) == 50
    assert board["mine"]["rank"] == 52 and board["mine"]["gap"] == 10
    speed = client.get(BOARD+"?kind=speed").json()
    assert speed["mine"]["rank"] == 1 and speed["mine"]["value"] == 1000


def test_racing_results_cannot_replace_each_other(client, monkeypatch):
    sign_in(client)
    game = client.post(START).json()
    then = encore.now()
    monkeypatch.setattr(encore, "now", lambda: then + 3000)
    variants = [
        {"id": game["id"], "ticks": 260, "moves": [[0, 180], [130, x]]}
        for x in (180, 40)
    ]
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda data: client.post(END, json=data), variants))
    assert sorted(r.status_code for r in results) == [200, 409]
    winner = next(i for i,r in enumerate(results) if r.status_code == 200)
    assert results[winner].json()["score"] == [10, 0][winner]
    assert client.post(END,json=variants[winner]).json() == results[winner].json()
    assert len(client.get(BOARD).json()["entries"]) == (1 if winner == 0 else 0)


def test_late_submission_and_fresh_start(client, monkeypatch):
    sign_in(client)
    game = client.post(START).json()
    then = encore.now()
    monkeypatch.setattr(encore, "now", lambda: then + encore.DAY + 1)
    data = {"id": game["id"], "ticks": 200, "moves": [[0, 180]]}
    assert client.post(END,json=data).status_code == 410
    next_game = client.post(START).json()
    assert next_game["sequence"] == game["sequence"]
    assert next_game["id"] != game["id"]
    assert client.post(END,json=data).status_code == 404
