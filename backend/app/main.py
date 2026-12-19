import asyncio
import logging
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.api.v1 import router
from app.api.v1.games import assets
from app.config import Settings
from app.db import build_engine
from app.services.game_files import UploadSlots, sweep_history
from app.services.game_objects import GameObjects, StorageError

logger = logging.getLogger("uvicorn.error")


async def maintain_game_history(app: FastAPI, stopped: asyncio.Event):
    # Reviews enforce the cap immediately. Sweep older data and interrupted
    # deletions independently, without delaying startup or the health check.
    delay = 60
    while not stopped.is_set():
        try:
            await asyncio.wait_for(stopped.wait(), timeout=delay)
            return
        except TimeoutError:
            pass
        try:
            await asyncio.to_thread(sweep_history, app.state.engine,
                                    Path(app.state.settings.game_storage), app.state.objects)
        except Exception:
            logger.exception("清理历史游戏版本失败，将在下次巡检重试")
        delay = 3600


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.engine = build_engine(settings)
        app.state.objects = GameObjects(settings) if settings.game_storage_backend == "rustfs" else None
        app.state.upload_slots = UploadSlots(
            settings.game_upload_concurrency, settings.game_upload_wait_seconds
        )
        stopped = asyncio.Event()
        maintenance = asyncio.create_task(maintain_game_history(app, stopped))
        try:
            yield
        finally:
            stopped.set()
            await maintenance
            if app.state.objects:
                app.state.objects.close()
            app.state.engine.dispose()

    app = FastAPI(
        title="花咲浓Official API",
        version="0.2.0",
        lifespan=lifespan,
        openapi_url="/openapi.json" if settings.docs else None,
    )
    app.state.settings = settings

    @app.exception_handler(StorageError)
    async def storage_unavailable(request: Request, exc: StorageError):
        logger.error("game_storage_error request_id=%s %s", request.state.request_id, exc)
        return JSONResponse({"detail": "游戏存储暂不可用"}, status_code=503,
                            headers={"Retry-After": "3"})

    @app.middleware("http")
    async def handle_request(request: Request, call_next):
        request.state.request_id = uuid.uuid4().hex
        domain = request.app.state.settings.game_domain
        host = request.headers.get("host", "").lower()
        if host.endswith("." + domain) or (host == domain) != request.url.path.startswith("/play/"):
            return Response(status_code=404)
        if request.method not in {"GET", "HEAD", "OPTIONS"} and (
            request.headers.get("x-hana-client") != "web"
            or request.headers.get("sec-fetch-site") == "cross-site"
        ):
            response = JSONResponse({"detail": "请求来源无效"}, status_code=403)
        else:
            response = await call_next(request)
        response.headers["X-Request-ID"] = request.state.request_id
        response.headers.setdefault("Cache-Control", "no-store")
        return response

    @app.exception_handler(RequestValidationError)
    async def invalid_input(request: Request, exc: RequestValidationError):
        # 禁止把登录密码等原始输入回显到错误响应中。
        return JSONResponse({"detail": "请检查输入格式和长度"}, status_code=422)

    @app.exception_handler(IntegrityError)
    async def conflict(request: Request, exc: IntegrityError):
        detail = (
            "歌曲编号已存在"
            if request.url.path == "/api/v1/admin/songs"
            else "数据已更新，请刷新重试"
        )
        return JSONResponse({"detail": detail}, status_code=409)

    @app.exception_handler(SQLAlchemyError)
    async def unavailable(request: Request, exc: SQLAlchemyError):
        logger.error(
            "database_error request_id=%s type=%s",
            request.state.request_id,
            type(exc).__name__,
        )
        return JSONResponse(
            {"detail": "数据服务暂不可用"},
            status_code=503,
            headers={"Retry-After": "3"},
        )

    app.include_router(router)
    app.include_router(assets)
    return app


app = create_app()
