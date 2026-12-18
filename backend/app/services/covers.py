"""仅管理员按歌名检索。公开歌单不查询第三方，后台不接受自定义图片 URL。"""

import re
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from threading import Lock
from time import monotonic
from typing import Literal
from unicodedata import normalize

import httpx
from fastapi import HTTPException

Source = Literal["qq", "netease", "deezer"]
Candidate = dict[str, str]
LIMIT = 3
QQ_ALBUM = r"^[A-Za-z0-9]{14}$"
_pool = ThreadPoolExecutor(max_workers=3)
_lock = Lock()
_next_lookup: dict[Source, float] = {}
_headers = {"User-Agent": "Hanasakinou/1.0 (https://live.bilibili.com/21345204)"}
_picture = re.compile(
    r"https?://(p[1-9]\d?\.music\.126\.net/[A-Za-z0-9_-]+={0,2}/([0-9]+)\.jpg)"
)


def _year(seconds: int) -> str:
    if not 0 < seconds < 4102444800:
        return ""
    return str(datetime.fromtimestamp(seconds, timezone(timedelta(hours=8))).year)


def _key(title: str) -> str:
    return "".join(normalize("NFKC", title).casefold().split())


def _artists(credits: list[dict]) -> str:
    return " / ".join(
        c["name"] for c in credits if isinstance(c, dict) and c.get("name")
    )[:160]


def _qq(title: str) -> Iterator[Candidate]:
    response = httpx.get(
        "https://c.y.qq.com/soso/fcgi-bin/client_search_cp",
        params={"w": title, "format": "json", "p": 1, "n": LIMIT},
        headers=_headers,
        timeout=4,
    )
    response.raise_for_status()
    payload = response.json()
    if payload.get("code") != 0:
        raise ValueError("QQ 音乐查询失败")
    for track in payload["data"]["song"].get("list", []):
        mid = track.get("albummid") or ""
        if not re.fullmatch(QQ_ALBUM, mid):
            continue
        yield {
            "id": "qq:" + mid,
            "title": track["songname"][:160],
            "artist": _artists(track.get("singer", [])),
            "album": (track.get("albumname") or track["songname"])[:160],
            "year": _year(track.get("pubtime") or 0),
            "image": "/api/v1/admin/covers/qq/" + mid,
        }


@lru_cache(maxsize=32)
def qq_image(mid: str) -> bytes:
    # QQ 图片不支持跨域画布读取。只允许固定图床的专辑缩略图。
    url = f"https://y.gtimg.cn/music/photo_new/T002R500x500M000{mid}.jpg"
    try:
        with httpx.stream("GET", url, headers=_headers, timeout=4) as response:
            response.raise_for_status()
            data = bytearray()
            for chunk in response.iter_bytes():
                if len(data) + len(chunk) > 1024 * 1024:
                    raise ValueError("图片过大")
                data.extend(chunk)
            if not data.startswith(b"\xff\xd8\xff"):
                raise ValueError("图片格式错误")
            return bytes(data)
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(502, "QQ 音乐封面暂不可用") from exc


def _netease(title: str) -> Iterator[Candidate]:
    response = httpx.get(
        "https://music.163.com/api/cloudsearch/pc",
        params={"s": title, "type": 1, "limit": LIMIT, "offset": 0},
        headers=_headers,
        timeout=4,
    )
    response.raise_for_status()
    payload = response.json()
    if payload.get("code") != 200:
        raise ValueError("网易云音乐查询失败")
    for track in payload["result"].get("songs", []):
        album = track.get("al") or {}
        match = _picture.fullmatch(album.get("picUrl") or "")
        if not match:
            continue
        yield {
            "id": "netease:" + match[2],
            "title": track["name"][:160],
            "artist": _artists(track.get("ar", [])),
            "album": (album.get("name") or track["name"])[:160],
            "year": _year((track.get("publishTime") or 0) // 1000),
            "image": f"https://{match[1]}?param=500y500",
        }


def _deezer(title: str) -> Iterator[Candidate]:
    response = httpx.get(
        "https://api.deezer.com/search",
        params={"q": title, "limit": LIMIT},
        headers=_headers,
        timeout=4,
    )
    response.raise_for_status()
    for track in response.json()["data"]:
        album = track.get("album") or {}
        image = album.get("md5_image") or ""
        if not re.fullmatch("[a-f0-9]{32}", image):
            continue
        yield {
            "id": "deezer:" + image,
            "title": track["title"][:160],
            "artist": (track.get("artist") or {}).get("name", "")[:160],
            "album": (album.get("title") or track["title"])[:160],
            "year": "",
            "image": f"https://cdn-images.dzcdn.net/images/cover/{image}/500x500-000000-80-0-0.jpg",
        }


_sources = {"qq": _qq, "netease": _netease, "deezer": _deezer}


@lru_cache(maxsize=128)
def lookup(title: str, source: Source) -> list[Candidate]:
    with _lock:
        now = monotonic()
        if now < _next_lookup.get(source, 0):
            raise HTTPException(429, "请稍等一秒再查询封面")
        _next_lookup[source] = now + 1.1

    try:
        query = _key(title)
        # 第三方搜索也可能命中歌手或专辑。优先同名歌曲，再列出现场版等变体。
        matches = [item for item in _sources[source](title) if query in _key(item["title"])]
        matches.sort(key=lambda item: _key(item["title"]) != query)
        found = {}
        for item in matches:
            found.setdefault(item["id"], {**item, "source": source})
            if len(found) == LIMIT:
                break
        return list(found.values())
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError) as exc:
        raise HTTPException(503, "封面服务暂不可用") from exc


def search(title: str, source: Source | Literal["all"]) -> list[Candidate]:
    if source != "all":
        return lookup(title, source)

    pending = [_pool.submit(lookup, title, name) for name in _sources]
    groups = []
    errors = []
    for future in pending:
        try:
            groups.append(future.result())
        except HTTPException as exc:
            errors.append(exc)
    if not groups:
        raise errors[0]

    # 轮流取各来源的候选，同名优先，避免同一歌手的同一张专辑占满三格。
    query = _key(title)
    items = [group[i] for i in range(LIMIT) for group in groups if i < len(group)]
    items.sort(key=lambda item: _key(item["title"]) != query)
    unique = {}
    for item in items:
        unique.setdefault((_key(item["artist"]), _key(item["album"])), item)
    return list(unique.values())[:LIMIT]
