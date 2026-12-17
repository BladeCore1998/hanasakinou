"""Authoritative results for Christmas Encore. Only inputs cross the wire."""
import hashlib
import json
import secrets
import subprocess
from pathlib import Path
from random import Random
from threading import BoundedSemaphore
from time import time
from typing import Annotated, Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.models import Account, EncoreRound as Round

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "encore/replay.mjs"
if not SCRIPT.is_file():
    SCRIPT = ROOT.parent / "front/games/encore/replay.mjs"
SLOTS = BoundedSemaphore(3)
VERSION = 1
# Every player sees the same order for this edition.
SEQUENCE = [1, 1] + Random("encore-2026-v1").choices([1, 1, 2, 2, 3], k=1024)
DAY = 86_400_000


class Start(BaseModel):
    nickname: str | None = Field(None, pattern=r"^[一-鿿a-zA-Z0-9_]{1,12}$")


Tick = Annotated[int, Field(strict=True, ge=0, le=108000)]
Position = Annotated[int, Field(strict=True, ge=0, le=360)]


class Replay(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=r"^[a-f0-9]{32}$")
    ticks: Tick
    moves: list[tuple[Tick, Position]] = Field(min_length=1, max_length=1024)
    checkpoint: bool = False


def now():
    return int(time() * 1000)


def start(db: Session, account: Account, data: Start):
    current = now()
    db.execute(delete(Round).where(
        Round.account_id == account.id, Round.started < current - DAY,
        Round.finished.is_(None), Round.speed.is_(None),
    ))
    account.encore_name = data.nickname or account.encore_name or "小花浓" + secrets.token_hex(3)
    game = Round(id=secrets.token_hex(16), started=current, account_id=account.id, version=VERSION)
    db.add(game)
    db.commit()
    return {"id": game.id, "sequence": SEQUENCE, "album": account.encore_album, "nickname": account.encore_name}


def replay(data: Replay):
    if not SLOTS.acquire(blocking=False):
        raise HTTPException(503, "结算繁忙，请重试")
    try:
        payload = {"sequence": SEQUENCE, "moves": data.moves, "ticks": data.ticks}
        proc = subprocess.run(
            ["node", "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", str(SCRIPT)],
            input=json.dumps(payload), text=True, capture_output=True, check=True, timeout=4,
        )
        result = json.loads(proc.stdout)
    except (OSError, subprocess.SubprocessError, ValueError) as err:
        raise HTTPException(503, "暂时无法重放本局") from err
    finally:
        SLOTS.release()
    if result is None or (data.checkpoint and not result["speed"]):
        raise HTTPException(422, "投放记录无效")
    return result


def signature(value):
    return hashlib.sha256(json.dumps(value).encode()).hexdigest()


def settle(db: Session, account: Account, data: Replay):
    game = db.get(Round, data.id)
    if not game or game.account_id != account.id:
        raise HTTPException(404, "找不到本局")
    receipt = signature([data.ticks, data.moves])
    if game.finished or (data.checkpoint and game.speed):
        if game.receipt == receipt or (data.checkpoint and game.speed):
            return {"score": game.score, "speed": game.speed}
        raise HTTPException(409, "本局已结算")
    age = now() - game.started
    if age > DAY or game.version != VERSION:
        raise HTTPException(410, "本局已过期")
    if data.ticks * 1000 > (age + 250) * 120:
        raise HTTPException(422, "对局时间不符")
    result = replay(data)
    speed = result["speed"]
    # Lock in all moves strictly before the step that made tier nine.
    prefix = signature([m for m in data.moves if m[0] < speed]) if speed else None
    if game.speed and (speed != game.speed or prefix != game.prefix):
        raise HTTPException(409, "返场前的记录不一致")
    values = {"tier": result["tier"]}
    if speed:
        values.update(speed=speed, reached=game.reached or now(), prefix=prefix)
    if not data.checkpoint:
        values.update(score=result["score"], finished=now(), receipt=receipt)
    written = db.execute(update(Round).where(
        Round.id == game.id, Round.finished.is_(None), Round.speed == game.speed
    ).values(**values).execution_options(synchronize_session=False))
    if not written.rowcount:
        db.rollback()
        raise HTTPException(409, "成绩更新中，请重试")
    db.execute(update(Account).where(Account.id == account.id).values(
        encore_album=Account.encore_album.op("|")(result["album"])
    ).execution_options(synchronize_session=False))
    db.commit()
    return {"score": values.get("score"), "speed": speed}


def rankings(db: Session, player: Account | None, kind: Literal["score", "speed"]):
    # First select each player's best game, then assign global positions.
    def order(c):
        if kind == "score":
            return (c.score.desc(), c.tier.desc(), c.finished, c.id)
        return (c.speed, c.reached, c.id)

    best = select(
        Round.id, Round.account_id, Round.score, Round.tier, Round.speed, Round.reached, Round.finished,
        func.row_number().over(partition_by=Round.account_id, order_by=order(Round)).label("choice"),
    ).where((Round.score > 0) if kind == "score" else Round.speed.is_not(None)).subquery()
    c = best.c
    value = c.score if kind == "score" else c.speed
    ranked = select(
        c.account_id, Account.encore_name.label("name"), c.tier, value.label("value"),
        func.row_number().over(order_by=order(c)).label("rank"),
        func.lag(value).over(order_by=order(c)).label("previous"),
    ).join(Account, Account.id == c.account_id).where(c.choice == 1).subquery()
    condition = ranked.c.rank <= 50
    if player:
        condition |= ranked.c.account_id == player.id
    records = db.execute(select(ranked).where(condition).order_by(ranked.c.rank))
    entries, mine = [], None
    for row in records:
        entry = dict(rank=row.rank, name=row.name, value=row.value, tier=row.tier,
                     gap=abs(row.previous - row.value) if row.previous is not None else 0)
        if player and player.id == row.account_id:
            mine = entry
        if row.rank <= 50:
            entries.append(entry)
    return {"entries": entries, "mine": mine,
            "nickname": player.encore_name if player else None,
            "album": player.encore_album if player else 0}
