FROM node:24.24.0-bookworm-slim AS gamebuilder
WORKDIR /web
ENV CI=true
RUN npm install --global pnpm@11.12.0
COPY --from=gamefront package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY --from=gamefront games ./games
COPY --from=gamefront public/games ./public/games
COPY --from=gamefront app ./app
RUN pnpm game

FROM python:3.12.16-slim-bookworm
ENV TZ=Asia/Shanghai
COPY --from=ghcr.io/astral-sh/uv:0.12.23 /uv /usr/local/bin/uv
WORKDIR /srv
ENV UV_LINK_MODE=copy PATH="/srv/.venv/bin:$PATH" PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev && useradd --system --uid 10001 hana
COPY app ./app
COPY alembic.ini ./
COPY migrations ./migrations
COPY --from=node:24.24.0-bookworm-slim /usr/local/bin/node /usr/local/bin/node
COPY --from=gamefront games/encore/physics.ts games/encore/replay.mjs ./encore/
COPY --from=gamebuilder /web/.encore ./game-build
RUN mkdir /srv/.game-files && chown hana /srv/.game-files
RUN apt-get update && apt-get install -y --no-install-recommends libstdc++6=12.2.0-14+deb12u1 \
    && apt-get clean && node --version
USER hana
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--limit-concurrency", "64", "--timeout-graceful-shutdown", "15"]
