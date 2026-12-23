FROM python:3.13-slim

# Versión fija de uv: una imagen `latest` cambia sin aviso entre dos builds.
COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /uvx /bin/

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_NO_CACHE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app \
    PATH="/app/.venv/bin:$PATH"

RUN useradd --system --uid 10001 --no-create-home app
WORKDIR /app
RUN chown app /app
USER app

# Dependencias primero: esta capa se reutiliza mientras no cambien pyproject.toml ni uv.lock.
COPY --chown=app pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY --chown=app alembic.ini ./
COPY --chown=app alembic ./alembic
COPY --chown=app app ./app

EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
    CMD python -c "import os,urllib.request,sys; sys.exit(0 if urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", \"8000\")}/health', timeout=2).status == 200 else 1)"

# `--proxy-headers` confía en X-Forwarded-* solo de las IP de FORWARDED_ALLOW_IPS. Por defecto
# es 127.0.0.1 (restringido: ninguna cabecera de un cliente directo se acepta). Detrás de un
# proxy inverso, fijarla a la IP o red del proxy; nunca `*` con el puerto publicado.
# PORT: 8000 por defecto; Render (y otros) lo fijan ellos.
ENV FORWARDED_ALLOW_IPS=127.0.0.1
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port \"${PORT:-8000}\" --proxy-headers --forwarded-allow-ips \"$FORWARDED_ALLOW_IPS\""]
