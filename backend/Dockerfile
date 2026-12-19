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
RUN mkdir /srv/.game-files && chown hana /srv/.game-files
USER hana
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--limit-concurrency", "64", "--timeout-graceful-shutdown", "15"]
