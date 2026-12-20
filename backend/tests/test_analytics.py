from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

from sqlalchemy.orm import Session

from app.api import v1
from app.models import SiteStats
from tests.test_api import API, sign_in

VISITS = API + "/visits"
ANALYTICS = API + "/admin/analytics"


def test_only_admin_can_read_visits(client):
    assert client.get(VISITS).status_code == 405
    assert client.get(ANALYTICS).status_code == 401
    assert client.post(VISITS, headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403
    assert client.post(VISITS).json() == {"recorded": True}
    sign_in(client)
    assert client.post(VISITS).json() == {"recorded": True}
    assert client.get(ANALYTICS).status_code == 403
    assert client.get(ANALYTICS + "?period=all").status_code == 403
    sign_in(client, "manager", admin=True)
    assert client.get(ANALYTICS, headers={"X-Hana-Account": "reader"}).status_code == 409
    result = client.get(ANALYTICS)
    assert result.headers["cache-control"] == "no-store"
    assert result.json()["visits"] == 2
    assert client.get(ANALYTICS + "?period=other").status_code == 422
    assert client.get(ANALYTICS).json() == result.json()
    assert client.post(API + "/logout").is_success
    assert client.get(ANALYTICS).status_code == 401


def test_daily_counts_keep_old_total_and_distinguish_missing_days(client, monkeypatch):
    with Session(client.app.state.engine) as db:
        db.get(SiteStats, 1).visits = 125
        db.commit()
    day = date(2026, 12, 31)
    monkeypatch.setattr(v1, "visit_day", lambda: day)
    with ThreadPoolExecutor(max_workers=5) as pool:
        results = list(pool.map(lambda _: client.post(VISITS), range(10)))
    assert all(result.json() == {"recorded": True} for result in results)
    day += timedelta(days=2)
    assert client.post(VISITS).is_success
    sign_in(client, admin=True)
    data = client.get(ANALYTICS).json()
    assert data["visits"] == 136
    assert len(data["daily"]) == 30
    assert data["daily"][-4:] == [
        {"date": "2026-12-30", "visits": None},
        {"date": "2026-12-31", "visits": 10},
        {"date": "2027-01-01", "visits": 0},
        {"date": "2027-01-02", "visits": 1},
    ]
    day += timedelta(days=29)
    assert client.post(VISITS).is_success
    week = client.get(ANALYTICS + "?period=7d").json()
    month = client.get(ANALYTICS + "?period=30d").json()
    history = client.get(ANALYTICS + "?period=all").json()
    assert [len(item["daily"]) for item in (week, month, history)] == [7, 30, 32]
    assert [item["period_visits"] for item in (week, month, history)] == [1, 2, 137]
    assert week["daily"] == month["daily"][-7:] == history["daily"][-7:]
    assert month["daily"][0] == {"date": "2027-01-02", "visits": 1}
    assert history["daily"][0] == {"date": "2026-12-31", "visits": 10}
    assert history["undated_visits"] == 125
    assert history["visits"] == month["visits"] == week["visits"] == 137
