"""只检索发行版本，不代理用户提供的 URL，也不在公开歌单请求中查第三方。"""

from functools import lru_cache
from threading import Lock
from time import monotonic
from uuid import UUID

import httpx
from fastapi import HTTPException

_lock = Lock()
_next_lookup = 0.0


def _phrase(value: str) -> str:
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


@lru_cache(maxsize=128)
def lookup(title: str, artist: str) -> list[dict[str, str]]:
    global _next_lookup
    with _lock:
        now = monotonic()
        if now < _next_lookup:
            raise HTTPException(429, "请稍等一秒再查询封面")
        _next_lookup = now + 1.1

    query = f"recording:{_phrase(title)} AND artist:{_phrase(artist)}"
    try:
        response = httpx.get(
            "https://musicbrainz.org/ws/2/recording/",
            params={"query": query, "fmt": "json", "limit": 8},
            headers={
                "User-Agent": "Hanasakinou/1.0 (https://live.bilibili.com/21345204)"
            },
            timeout=4,
        )
        response.raise_for_status()
        recordings = response.json()["recordings"]
        found: dict[str, dict[str, str]] = {}
        for recording in recordings:
            for release in recording.get("releases", []):
                key = str(UUID(release["id"]))
                if key not in found:
                    found[key] = {
                        "id": key,
                        "album": str(release["title"])[:160],
                        "year": str(release.get("date", ""))[:4],
                    }
                if len(found) == 6:
                    return list(found.values())
        return list(found.values())
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError) as exc:
        raise HTTPException(503, "封面服务暂不可用") from exc
