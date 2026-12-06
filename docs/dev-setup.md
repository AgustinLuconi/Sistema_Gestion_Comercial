# Guía de desarrollo

## Requisitos

- **Docker** con Compose (base de datos, API y worker).
- **uv** para el backend (Python 3.13 lo gestiona uv).
- **pnpm** para el frontend. En esta máquina vive en el Node 24 de nvm y no está en el `PATH`; en cada shell:

  ```bash
  export PATH="$HOME/.nvm/versions/node/v24.19.0/bin:$PATH"
  ```

## Puertos

| Servicio | Puerto local |
| --- | --- |
| PostgreSQL | 5440 |
| API (FastAPI) | 8100 |
| Frontend (Vite) | 3000 |

El 5432 queda libre de uso por este proyecto (puede estar ocupado por otros). En la red de Compose la base escucha en `db:5432`.

## Levantar el entorno

```bash
docker compose up -d --build   # db, migrate (alembic upgrade head), api y worker
docker compose ps              # api en http://localhost:8100 (docs en /docs)
docker compose down            # apagar sin borrar datos (con -v se borra el volumen)
```

Solo la base, para trabajar con `uv` en el host: `docker compose up -d db`. Los roles y las bases (`sistema_comercial` y `sistema_comercial_test`) se crean una única vez desde `docker/db/init/01-roles.sql` al crear el volumen.

## Backend

Para correr el backend en el host (fuera de Compose) copiá la configuración y completá el secreto; con `JWT_SECRET` vacío el login falla con 500:

```bash
cp backend/.env.example backend/.env
python -c "import secrets; print(secrets.token_urlsafe(48))"   # pegá el resultado en JWT_SECRET de backend/.env
```

`ENVIRONMENT` por defecto es `production` (falla cerrado: exige secreto de 32+ caracteres y oculta `/docs`); el `.env.example` lo fija en `development`.

```bash
cd backend
uv sync --frozen
uv run alembic upgrade head                 # migraciones contra la base de desarrollo (requiere DATABASE_OWNER_URL)
uv run pytest                               # contra PostgreSQL real, base *_test en el 5440
uv run ruff check . && uv run ruff format --check . && uv run mypy app
uv run python scripts/export_openapi.py     # regenera backend/openapi.json
```

Los tests usan por defecto las URLs de `localhost:5440` (ver `backend/tests/conftest.py`) y se niegan a correr contra una base cuyo nombre no termine en `_test`.

## CLI del operador

Alta y estado de comercios (sin pantalla de registro: lo hace el operador de la plataforma):

```bash
docker compose exec api python -m app.cli create-tenant --name "Kiosco Demo" --slug kiosco-demo --owner-email dueno@ejemplo.com
docker compose exec api python -m app.cli list-tenants
docker compose exec api python -m app.cli suspend-tenant --slug kiosco-demo
docker compose exec api python -m app.cli reactivate-tenant --slug kiosco-demo
```

`create-tenant` pide la contraseña del dueño por prompt; con `--password-stdin` la lee de la entrada estándar (nunca por argumento).

## Frontend

```bash
pnpm install
pnpm dev          # http://localhost:3000, proxy de /api hacia 8100
pnpm test         # vitest
pnpm build
pnpm gen:api      # regenera src/api/schema.d.ts desde backend/openapi.json
```

Tras cambiar un endpoint: `export_openapi.py` y luego `pnpm gen:api`, y se versionan ambos archivos (CI falla si no coinciden).

`pnpm typecheck` y `pnpm lint` arrastran deuda previa en `src/screens/`; no son requisito de CI todavía (tope de `tsc`: 87 errores, no debe subir).

## Integración continua

`.github/workflows/ci.yml` corre en cada PR: backend (ruff, mypy, pytest, contrato OpenAPI al día) y frontend (tipos generados al día, tests, build).
