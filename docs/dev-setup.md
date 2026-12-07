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

Pruebas por área y de concurrencia (necesitan la base: `docker compose up -d db`):

```bash
uv run pytest tests/core tests/identity                        # núcleo e identidad
uv run pytest tests/catalog tests/parties tests/inventory      # etapa 1
uv run pytest tests/inventory/test_stock_concurrency.py        # ajustes de stock simultáneos
uv run pytest tests/catalog/test_catalog_concurrency.py tests/parties/test_concurrency_and_totals.py
```

Las de concurrencia usan varias conexiones a la vez; conviene repetirlas (por ejemplo, tres veces seguidas) al tocar bloqueos, índices únicos o el servicio de stock.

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

### Regenerar el contrato de la API

Tras cambiar un endpoint o un esquema, desde la raíz del repositorio:

```bash
(cd backend && uv run python scripts/export_openapi.py)   # backend/openapi.json
pnpm gen:api                                              # src/api/schema.d.ts
git diff --exit-code -- backend/openapi.json src/api/schema.d.ts   # sin diferencias tras commitear
```

Se versionan ambos archivos; CI falla si no coinciden con el código.

### Lint y tipos

`pnpm typecheck` y `pnpm lint` arrastran deuda previa de la etapa 0. CI exige:

- eslint sin errores sobre la lista de archivos de `.github/workflows/ci.yml` (use la misma lista al correrlo en local);
- ningún error de `tsc` en `src/{api,auth,lib,hooks,test,routes,components}/`;
- que el total de errores de `tsc` no supere el tope actual (75, ver el workflow). Si baja, bajar el tope; si sube, CI falla.

Detalle de la deuda en [deuda-tecnica.md](deuda-tecnica.md).

## Verificar contra el stack real

Las pruebas unitarias no cubren todo; para ver una pantalla de punta a punta:

```bash
docker compose up -d --build
docker compose exec api python -m app.cli create-tenant --name "Comercio Demo" --slug comercio-demo --owner-email dueno@ejemplo.com
pnpm dev      # http://localhost:3000, proxy de /api hacia 8100
```

Iniciar sesión con el dueño y recorrer Productos, Proveedores y Clientes (alta, edición, borrado, paginación, ajuste de stock). Para la vista del cajero (sin costo, impuestos, stock mínimo ni proveedor), crear un usuario cajero y comprobar por API que ordenar o filtrar por campos ocultos devuelve 400. Los datos quedan en el volumen de Docker; `docker compose down` los conserva y `down -v` los borra.

## Integración continua

`.github/workflows/ci.yml` corre en cada PR: backend (ruff, mypy, pytest, contrato OpenAPI al día) y frontend (tipos generados al día, eslint y typecheck acotados, tests, build).
