# Etapa 0 — Fundaciones del backend: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Revisión 2026-12-05.** Reescrito después de mergear el rediseño del frontend (`navigation.ts`, `topbar.tsx`, sidebar nuevo) y de decidir que **ARCA y Mercado Pago van al final de todo**. Cambios respecto de la versión del 2026-12-02: el repo ya existe (no hay `git init`); `.env.example` estaba ignorado por `.gitignore`; la tarea de frontend se apoya en `navigation.ts` y se divide en dos (reglas de acceso, luego sesión y pantallas); el menú, el buscador `Ctrl+K` y los enlaces de inicio también respetan permisos; se limpia la caché de datos al cerrar sesión; se retira la etapa 0b del alcance.

**Goal:** Un backend FastAPI con PostgreSQL donde cada comercio está aislado por Row-Level Security, con usuarios, roles, login real (access token + refresh rotativo) y un frontend que exige sesión y muestra a cada rol solo lo que le corresponde.

**Architecture:** Monolito modular en `backend/` (API + worker sobre la misma base de código). Tres roles de base de datos: `sc_owner` (migraciones), `sc_app` (API y worker, sin `BYPASSRLS`) y `sc_admin` (solo CLI y tests, con `BYPASSRLS`). Cada petición abre una transacción que fija `app.tenant_id` y `app.user_id` con `set_config(..., true)`. El frontend consume tipos y cliente generados desde el OpenAPI, y deriva el menú y las guardas de ruta de una sola fuente: `navigation.ts`.

**Tech Stack:** Python 3.13 · uv · FastAPI 0.165 · SQLAlchemy 2.1 (async) + psycopg 3 · Alembic 1.20 · Pydantic 2.14 · pwdlib (Argon2id) · PyJWT · Procrastinate 3.12 · pytest 9 + pytest-asyncio 1.5 + httpx · ruff + mypy · PostgreSQL 18 · Docker Compose · (frontend existente) Vite 8 + React 19 + TanStack Router, más TanStack Query 5, openapi-typescript 7, openapi-fetch 0.17, openapi-react-query 0.5, Vitest 5. (Versiones comprobadas contra PyPI, npm y Docker Hub el 2026-12-05: todas existen.)

**Spec:** `docs/superpowers/specs/2026-12-02-backend-multicomercio-design.md` (aprobado; sección 13 revisada el 2026-12-05). Esta etapa implementa su fila "0. Fundaciones". ARCA (etapa 5) y Mercado Pago (etapa 6) **no se tocan aquí**: no se crean tablas fiscales ni de integraciones.

## Global Constraints

- Prefijo de la API `/api/v1`; `/docs`, `/redoc` y `/openapi.json` **no** se exponen cuando `ENVIRONMENT=production`.
- Contraseñas con **Argon2id**; access token de **15 minutos** (HS256); refresh token **opaco, rotativo**, guardado como hash (SHA-256), en cookie `HttpOnly` + `Secure` + `SameSite=Strict`, con `Path=/api/v1/auth`. Las operaciones con cookie exigen el encabezado `X-Requested-By: sistema-comercial` (protección CSRF).
- RLS: `ENABLE` **y** `FORCE ROW LEVEL SECURITY` en toda tabla de negocio con `tenant_id`; política `tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`; el usuario de la app **no es dueño de las tablas ni tiene `BYPASSRLS`**; una petición sin comercio fijado no ve ninguna fila.
- Permisos verificados **en el backend** en cada endpoint; el frontend solo oculta. Roles y permisos exactamente como la tabla de la sección 6 del spec.
- Tests con **pytest contra PostgreSQL real**, nunca SQLite. Cada tabla con `tenant_id` tiene prueba de aislamiento.
- Todas las marcas de tiempo son `timestamptz`; zona de negocio `America/Argentina/Buenos_Aires`.
- Dependencias del backend con `uv` (`pyproject.toml` + `uv.lock`); `ruff` y `mypy` limpios.
- Los logs **no** contienen contraseñas, tokens ni emails completos.
- Dinero: `NUMERIC`/`Decimal`, nunca `float` (esta etapa no maneja dinero; la regla rige desde la etapa 1).
- **Entorno de esta máquina (verificado el 2026-12-05):** `uv` 0.13, Docker 29 y el cliente `psql` 18 ya están instalados (no instalar). `pnpm` 11.24 **no está en el `PATH`**: vive en Node 24 de nvm; en cada shell usar `export PATH="$HOME/.nvm/versions/node/v24.19.0/bin:$PATH"`. El puerto **5432 está ocupado por otro proyecto**: **no reutilizar** esos Postgres (5432 y 5433). Puertos de este proyecto: PostgreSQL **5440**, API **8100**, frontend **3000** (ya fijado en `vite.config.ts`).
- Deuda previa del frontend, **medida el 2026-12-05 tras el merge del rediseño**: `tsc` 87 errores (todos en `src/screens/`) y `eslint` 27 errores + 3 advertencias (20 en `src/screens/`, 7 en `src/components/ui/` y `src/hooks/`). Esta etapa **no la paga ni la aumenta**: los archivos que toca deben quedar sin errores de `tsc` ni de `eslint`, y el total no puede subir. Los portones de CI para `typecheck` y `lint` completos se agregan cuando se pague la deuda.
- Fuera de alcance: lógica de negocio de catálogo, ventas, ARCA y Mercado Pago; registro autoservicio; envío de emails; cobro del SaaS.

## Review Focus

Entradas y condiciones que el spec implica pero ninguna tarea cubriría sola; cada una tiene su prueba en la tarea indicada.

1. **Email con mayúsculas o espacios** (`"  ANA@Shop.COM "`) debe iniciar sesión como `ana@shop.com` — Task 5.
2. **Token de acceso vivo de un comercio suspendido o de una membresía deshabilitada** debe dejar de funcionar en la siguiente petición, no a los 15 minutos — Task 6.
3. **Dos pestañas refrescan a la vez:** la segunda no debe cerrar la sesión de la primera (ventana de gracia de 10 s) — Task 5.
4. **Fuga de contexto de comercio entre peticiones** que reutilizan la misma conexión del pool — Task 2.
5. **Computadora compartida del mostrador:** al cerrar sesión y entrar otra persona, no deben quedar datos en caché de la anterior, y un cajero no debe ver secciones ajenas ni por el menú, ni por el buscador `Ctrl+K`, ni por el enlace de inicio — Tasks 10 y 11.

## Estructura de archivos

```
docker-compose.yml                         # db, migrate, api, worker
docker/db/init/01-roles.sql                # roles y bases (dev y test)
.github/workflows/ci.yml
docs/dev-setup.md
backend/
  pyproject.toml  .python-version  Dockerfile  alembic.ini  .env.example  openapi.json
  alembic/{env.py,script.py.mako,versions/0001_identity.py,versions/0002_procrastinate.py}
  scripts/export_openapi.py
  app/
    main.py                  # create_app(), app
    cli.py                   # comandos del operador
    worker.py                # procrastinate_app + task ping
    core/{config.py,clock.py,logging.py,db.py,rls.py,security.py,permissions.py,deps.py,audit.py}
    modules/identity/{models.py,schemas.py,service.py,router.py}
  tests/{conftest.py,test_health.py,test_acceptance.py,core/...,identity/...,test_worker.py}
src/                          # frontend existente
  api/{client.ts,client.test.ts,query.ts,schema.d.ts}
  auth/{access.ts,access.test.ts,session.ts,session.test.ts,use-auth.ts,auth-provider.tsx}
  components/{navigation.ts (modifica),sidebar.tsx (modifica),topbar.tsx (modifica)}
  routes/{__root.tsx (modifica),index.tsx (modifica),login.tsx,_app.tsx,_app/*.tsx}
```

---

### Task 1: Rama, base de datos de desarrollo y esqueleto de la API

**Files:**
- Create: `docker-compose.yml`, `docker/db/init/01-roles.sql`, `backend/pyproject.toml`, `backend/.python-version`, `backend/.env.example`, `backend/app/main.py`, `backend/app/core/{config.py,clock.py,logging.py}`, `backend/tests/{conftest.py,test_health.py}`
- Modify: `.gitignore`

**Interfaces:**
- Produces: `Settings` y `get_settings() -> Settings` en `app/core/config.py` con campos `environment: Literal["development","test","production"]`, `database_url`, `database_owner_url`, `database_admin_url` (`str`), `jwt_secret: SecretStr`, `access_token_minutes: int = 15`, `refresh_token_days: int = 30`, `refresh_reuse_grace_seconds: int = 10`, `cookie_secure: bool = True`, `cors_origins: list[str] = []`. `create_app(settings: Settings | None = None) -> FastAPI` en `app/main.py` (sin argumento usa `get_settings()`; con argumento permite probar `environment="production"`) y `app = create_app()` a nivel de módulo. `utcnow() -> datetime` (con zona UTC) y `BUENOS_AIRES: ZoneInfo` en `app/core/clock.py`.

- [ ] **Step 1: Rama y `.gitignore`.** El repo ya existe y `main` está limpia: `git status -sb` no muestra cambios. Crear la rama `git switch -c etapa-0-fundaciones`. En `.gitignore` agregar `.venv/`, `__pycache__/`, `.pytest_cache/`, `.ruff_cache/`, `.mypy_cache/` y, **debajo** de la línea `.env*`, la excepción `!.env.example` (hoy `.env*` ignora también las plantillas: ni `spikes/arca/.env.example`, que su README pide usar, ni el futuro `backend/.env.example` se versionan). Verificar con `git check-ignore -v spikes/arca/.env.example` → sin salida.
- [ ] **Step 2: Versionar la plantilla del spike.** Comprobar que `spikes/arca/.env.example` solo tiene marcadores (`ARCA_CUIT=` vacío, sin CUIT real). `git add .gitignore spikes/arca/.env.example && git commit -m "chore: versionar .env.example e ignorar cachés de Python"`.
- [ ] **Step 3: Escribir `docker/db/init/01-roles.sql`.** Crea los roles `sc_owner` (LOGIN), `sc_app` (LOGIN, `NOBYPASSRLS`), `sc_admin` (LOGIN, `BYPASSRLS`) con contraseñas de desarrollo; crea las bases `sistema_comercial` y `sistema_comercial_test` con dueño `sc_owner`; en **cada** base (`\connect`) ejecuta `ALTER DEFAULT PRIVILEGES FOR ROLE sc_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sc_app`, `... GRANT USAGE, SELECT ON SEQUENCES TO sc_app` y `... GRANT ALL ON TABLES TO sc_admin`.
- [ ] **Step 4: Crear `docker-compose.yml`** con `name: sistema-comercial` (evita choques con otros proyectos) y el servicio `db`: `postgres:18-alpine`, puerto `5440:5432`, volumen `sc_pgdata`, init montado en `/docker-entrypoint-initdb.d`, healthcheck con `pg_isready`.
- [ ] **Step 5: Verificar la base.** `docker compose up -d db`; luego `docker compose exec db psql -U sc_app -d sistema_comercial -tAc "select rolbypassrls from pg_roles where rolname = current_user"` → `f`, y con `-U sc_admin` → `t`.
- [ ] **Step 6: Escribir los tests que fallan** en `backend/tests/test_health.py`: `test_health_returns_ok` (`GET /health` → 200 y `{"status": "ok"}`), `test_docs_available_in_development` (`GET /docs` → 200), `test_docs_hidden_in_production` (con `environment="production"`: `/docs`, `/redoc`, `/openapi.json` → 404). `conftest.py` fija por `os.environ.setdefault` las URLs a `localhost:5440/sistema_comercial_test` con cada rol, `ENVIRONMENT=test`, `COOKIE_SECURE=false` y un `JWT_SECRET` de prueba de 32+ caracteres; y define `pytest-asyncio` en modo `auto` con `asyncio_default_fixture_loop_scope = "session"` y `asyncio_default_test_loop_scope = "session"` (en `pyproject.toml`).
- [ ] **Step 7: Ejecutar para verificar que fallan:** `cd backend && uv run pytest tests/test_health.py -v` → FAIL (`ModuleNotFoundError: app`).
- [ ] **Step 8: Crear `backend/pyproject.toml`** con las dependencias de la sección Tech Stack (cotas inferiores = las versiones comprobadas; incluir `pydantic[email]`, `pydantic-settings`, `uvicorn[standard]`, `sqlalchemy[asyncio]`, `psycopg[binary,pool]`, `pwdlib[argon2]`, `procrastinate`) y los grupos de desarrollo; `requires-python = ">=3.13"`; configurar `ruff` (line-length 100, reglas `E,F,I,B,UP,ASYNC`) y `mypy` (`strict = true` para `app/`). `.python-version` = `3.13` (uv la descarga: el sistema trae 3.14). `uv sync`. Crear `backend/.env.example` solo con marcadores.
- [ ] **Step 9: Implementar `Settings` (`pydantic-settings`), `create_app()` y `/health`;** `create_app` oculta docs en producción y monta CORS con `settings.cors_origins`; `logging.py` configura `logging.config.dictConfig` con formato JSON de una línea por evento.
- [ ] **Step 10: Ejecutar** `uv run pytest tests/test_health.py -v` → PASS (3 tests). `uv run ruff check . && uv run mypy app` → sin errores.
- [ ] **Step 11: Commit.**
```bash
git add -A && git commit -m "feat(backend): esqueleto FastAPI, config, PostgreSQL de desarrollo con roles"
```

---

### Task 2: Capa de base de datos, Alembic y utilidades de RLS

**Files:**
- Create: `backend/app/core/{db.py,rls.py}`, `backend/alembic.ini`, `backend/alembic/{env.py,script.py.mako}`, `backend/tests/core/test_tenant_session.py`
- Modify: `backend/tests/conftest.py`

**Interfaces:**
- Consumes: `Settings` (Task 1).
- Produces (en `app/core/db.py`): `class Base(DeclarativeBase)` con `naming_convention` estándar; `get_engine() -> AsyncEngine` (rol `sc_app`); `tenant_session(*, tenant_id: UUID | None = None, user_id: UUID | None = None, engine: AsyncEngine | None = None) -> AsyncIterator[AsyncSession]` (sin `engine` usa `get_engine()`; el parámetro permite probar el pool con un motor propio; async context manager: abre transacción, ejecuta `select set_config('app.tenant_id', :t, true), set_config('app.user_id', :u, true)` con `''` cuando es `None`, hace commit al salir y rollback ante excepción); `admin_session() -> AsyncIterator[AsyncSession]` (rol `sc_admin`, solo CLI y tests).
- Produces (en `app/core/rls.py`): `tenant_rls_sql(table: str) -> list[str]` (devuelve `ALTER TABLE … ENABLE`, `ALTER TABLE … FORCE` y `CREATE POLICY tenant_isolation … USING (…) WITH CHECK (…)` con la condición de Global Constraints) y `enable_tenant_rls(table: str) -> None` (ejecuta esas sentencias con `op.execute`).
- Produces (en `conftest.py`): fixture de sesión `migrated_db` que corre `alembic upgrade head` contra la base de test con `sc_owner`; fixture `admin_db` (`AsyncSession` de `sc_admin`); fixture autouse `clean_db` que antes de cada test trunca con `sc_admin` todas las tablas de `public` salvo `alembic_version` y las de Procrastinate.

- [ ] **Step 1: Escribir los tests que fallan** en `tests/core/test_tenant_session.py`:
  - `test_session_sets_tenant_and_user_context`: dentro de `tenant_session(tenant_id=a, user_id=u)`, `select current_setting('app.tenant_id', true)` devuelve `str(a)` y `app.user_id` devuelve `str(u)`.
  - `test_context_does_not_leak_between_sessions_on_same_connection` *(Review Focus 4)*: con un engine de `pool_size=1, max_overflow=0`, una sesión con tenant A seguida de una sesión **sin** tenant sobre la misma conexión física: la segunda ve `current_setting('app.tenant_id', true)` vacío o nulo y `select count(*) from rls_probe` = 0.
  - `test_rls_helper_isolates_rows`: con una tabla de prueba `rls_probe(id uuid pk, tenant_id uuid not null, note text)` creada por `sc_owner` aplicando `tenant_rls_sql`; el tenant A inserta y ve solo lo suyo; el tenant B no ve nada; sin tenant no ve nada; insertar con `tenant_id` ajeno falla con `psycopg.errors.InsufficientPrivilege`/violación de política; `UPDATE` de una fila ajena afecta 0 filas.
- [ ] **Step 2: Ejecutar para verificar que fallan:** `uv run pytest tests/core -v` → FAIL.
- [ ] **Step 3: Implementar `db.py` y `rls.py`** según las firmas anteriores. Motor async con `postgresql+psycopg://`; `expire_on_commit=False`.
- [ ] **Step 4: Configurar Alembic** (`alembic init` adaptado): `env.py` usa `settings.database_owner_url` en modo async, `target_metadata = Base.metadata`, `compare_type=True`, y `version_table_schema="public"`.
- [ ] **Step 5: Implementar las fixtures** `migrated_db`, `admin_db`, `clean_db` en `conftest.py` (en esta tarea `alembic upgrade head` aún no tiene migraciones: debe correr sin error).
- [ ] **Step 6: Ejecutar** `uv run pytest tests/core -v` → PASS. `ruff` y `mypy` limpios.
- [ ] **Step 7: Commit:** `git add -A && git commit -m "feat(backend): sesiones con contexto de comercio, Alembic y helper de RLS"`.

---

### Task 3: Modelo de identidad con RLS

**Files:**
- Create: `backend/app/modules/identity/models.py`, `backend/alembic/versions/0001_identity.py`, `backend/tests/identity/{test_isolation.py,test_migrations.py}`, `backend/tests/core/test_rls_coverage.py`

**Interfaces:**
- Consumes: `Base`, `tenant_session`, `admin_session`, `enable_tenant_rls` (Task 2).
- Produces (modelos SQLAlchemy 2, columnas tipadas con `Mapped[...]`, claves `uuid` con `gen_random_uuid()`, `created_at timestamptz default now()`):
  - `Tenant(id, name, slug, status, created_at)` — `slug` único con `CHECK (slug ~ '^[a-z0-9-]{3,40}$')`; `status IN ('active','suspended')` por defecto `active`.
  - `User(id, email, password_hash, is_active, created_at, last_login_at)` — índice único sobre `lower(email)`.
  - `Membership(id, tenant_id→tenants, user_id→users, role, status, created_at)` — `role IN ('owner','admin','cashier')`, `status IN ('active','disabled')`, `UNIQUE (tenant_id, user_id)`.
  - `RefreshToken(id, user_id, tenant_id, family_id uuid, token_hash unique, created_at, expires_at, rotated_at null, revoked_at null, user_agent null)`.
  - `LoginAttempt(id bigserial, email, ip, succeeded bool, created_at)`.
  - `AuditLog(id bigserial, tenant_id null→tenants, actor_user_id null, action, entity, entity_id, data jsonb default '{}', created_at)`.
- Produces (políticas):
  - `memberships`: `ENABLE`+`FORCE`; `SELECT` permitido si `tenant_id = app.tenant_id` **o** `user_id = app.user_id`; `INSERT/UPDATE/DELETE` solo si `tenant_id = app.tenant_id`.
  - `tenants`: `ENABLE`+`FORCE`; `SELECT` si `id = app.tenant_id` o `id IN (select tenant_id from memberships where user_id = app.user_id)`; **sin** permisos de escritura para `sc_app` (`REVOKE INSERT, UPDATE, DELETE`).
  - `audit_log`: `enable_tenant_rls`; `sc_app` solo `SELECT` e `INSERT` (`REVOKE UPDATE, DELETE`).
  - `users`, `refresh_tokens`, `login_attempts`: sin RLS (se consultan antes de conocer el comercio); jamás se exponen por endpoints. Se listan en una constante `RLS_EXEMPT = {"users", "refresh_tokens", "login_attempts"}` en el test de cobertura, con el motivo.

- [ ] **Step 1: Escribir los tests que fallan:**
  - `test_isolation.py::test_member_sees_only_own_tenant_memberships`: con dos comercios A y B y un usuario en cada uno (creados con `admin_db`), `tenant_session(tenant_id=A)` lista solo las membresías de A.
  - `::test_user_context_lists_own_memberships_across_tenants`: un usuario miembro de A y B, con `tenant_session(user_id=u)` y sin comercio, ve sus dos membresías y los nombres de ambos comercios, y ninguna membresía de otros usuarios.
  - `::test_no_context_sees_nothing`: sin comercio ni usuario, `memberships`, `tenants` y `audit_log` devuelven 0 filas.
  - `::test_app_role_cannot_write_tenants_or_modify_audit_log`: `INSERT/UPDATE` en `tenants` y `UPDATE/DELETE` en `audit_log` con `sc_app` → `InsufficientPrivilege`.
  - `::test_audit_log_scoped_to_tenant`: una fila de A no la ve B.
  - `test_rls_coverage.py::test_every_tenant_table_has_enabled_forced_rls_and_policy`: consulta `pg_catalog` y, para **toda** tabla de `public` con columna `tenant_id` fuera de `RLS_EXEMPT`, exige `relrowsecurity`, `relforcerowsecurity` y al menos una política en `pg_policies`.
  - `test_migrations.py::test_upgrade_downgrade_roundtrip`: `alembic downgrade base` y `upgrade head` terminan sin error.
- [ ] **Step 2: Ejecutar para verificar que fallan:** `uv run pytest tests/identity tests/core/test_rls_coverage.py -v` → FAIL.
- [ ] **Step 3: Implementar los modelos** con las columnas y restricciones de la sección Interfaces.
- [ ] **Step 4: Escribir `0001_identity.py`** a mano (revisar contra `alembic revision --autogenerate`): crea las tablas, usa `gen_random_uuid()` nativo, aplica las políticas anteriores y los `REVOKE`; `downgrade` borra todo.
- [ ] **Step 5: Ejecutar** `uv run pytest tests/identity tests/core -v` → PASS.
- [ ] **Step 6: Commit:** `git add -A && git commit -m "feat(identity): tablas de comercios, usuarios y membresías con RLS"`.

---

### Task 4: Primitivas de seguridad y permisos

**Files:**
- Create: `backend/app/core/{security.py,permissions.py}`, `backend/tests/core/{test_security.py,test_permissions.py}`

**Interfaces:**
- Consumes: `Settings`, `utcnow` (Task 1).
- Produces (`permissions.py`): `class Role(StrEnum)`: `owner`, `admin`, `cashier`. `class Permission(StrEnum)` con valores `catalog.read`, `sales.create`, `cash.own`, `cash.all`, `sales.void`, `catalog.manage`, `purchasing.manage`, `reports.view`, `settings.manage`, `users.manage`. `ROLE_PERMISSIONS: dict[Role, frozenset[Permission]]` y `permissions_for(role: Role) -> frozenset[Permission]`.
- Produces (`security.py`): `hash_password(plain: str) -> str` y `verify_password(plain: str, hashed: str) -> bool` (Argon2id con `PasswordHash.recommended()`); `@dataclass(frozen=True) AccessClaims(user_id: UUID, tenant_id: UUID, role: Role)`; `create_access_token(*, user_id: UUID, tenant_id: UUID, role: Role) -> str`; `decode_access_token(token: str) -> AccessClaims` (lanza `InvalidTokenError` ante firma mala, expirado, `alg=none` o claims faltantes); `generate_refresh_token() -> tuple[str, str]` (token plano de 256 bits URL-safe y su hash SHA-256 hex); `hash_refresh_token(plain: str) -> str`.

- [ ] **Step 1: Escribir los tests que fallan:**
  - `test_permissions.py::test_role_permissions_match_spec_table`: `permissions_for(Role.cashier) == {catalog.read, sales.create, cash.own}`; `permissions_for(Role.admin) == cashier ∪ {cash.all, sales.void, catalog.manage, purchasing.manage, reports.view}`; `permissions_for(Role.owner) == admin ∪ {settings.manage, users.manage}`; el cajero **no** tiene `users.manage`, `reports.view` ni `catalog.manage`; el administrador **no** tiene `users.manage` ni `settings.manage`.
  - `test_security.py::test_hash_and_verify`, `::test_wrong_password_fails`, `::test_hash_is_argon2id` (el hash empieza con `$argon2id$`), `::test_access_token_roundtrip`, `::test_expired_token_rejected` (con `utcnow` fijado 16 minutos después), `::test_tampered_token_rejected`, `::test_alg_none_token_rejected`, `::test_refresh_token_hash_is_stable_and_plain_is_not_stored` (`hash_refresh_token(plain) == hash`, 43+ caracteres de entropía, dos generaciones distintas).
- [ ] **Step 2: Ejecutar para verificar que fallan:** `uv run pytest tests/core/test_security.py tests/core/test_permissions.py -v` → FAIL.
- [ ] **Step 3: Implementar `permissions.py` y `security.py`** con las firmas anteriores. JWT HS256 con `settings.jwt_secret`; claims `sub`, `tid`, `role`, `iat`, `exp`; exigir `algorithms=["HS256"]` al decodificar. Si `environment != "development"` y el secreto tiene menos de 32 caracteres, `get_settings()` falla al arrancar.
- [ ] **Step 4: Ejecutar** los mismos tests → PASS; `ruff` y `mypy` limpios.
- [ ] **Step 5: Commit:** `git add -A && git commit -m "feat(core): hashing Argon2id, JWT de acceso, refresh tokens y matriz de permisos"`.

---

### Task 5: Servicio y endpoints de autenticación

**Files:**
- Create: `backend/app/modules/identity/{schemas.py,service.py,router.py}`, `backend/tests/identity/test_auth_flow.py`
- Modify: `backend/app/main.py` (incluir el router bajo `/api/v1`)

**Interfaces:**
- Consumes: `tenant_session`, `admin_session`, modelos de identidad (Tasks 2–3), `hash_password`, `verify_password`, `create_access_token`, `generate_refresh_token`, `hash_refresh_token`, `permissions_for` (Task 4), `utcnow`.
- Produces (`service.py`): excepciones `InvalidCredentials`, `TooManyAttempts`, `TenantSuspended`, `MembershipDisabled`, `InvalidRefresh`; `normalize_email(raw: str) -> str` (strip + lowercase); `authenticate(email: str, password: str, *, ip: str) -> User`; `list_active_memberships(user_id: UUID) -> list[MembershipInfo]` (`MembershipInfo(tenant_id, tenant_name, role)`); `start_session(user: User, tenant_id: UUID, *, user_agent: str | None) -> IssuedSession` (`IssuedSession(access_token, expires_in, refresh_token)`); `rotate_refresh(refresh_plain: str) -> IssuedSession`; `revoke_refresh(refresh_plain: str) -> None`.
- Produces (HTTP): `POST /api/v1/auth/login` (`{email, password(1..128), tenant_id?}` → `{access_token: str | None, token_type: "bearer", expires_in: int, memberships: [{tenant_id, tenant_name, role}]}`; si hay **una** membresía activa o llega `tenant_id`, emite sesión y cookie `refresh_token`; si hay varias y no llega `tenant_id`, `access_token` es `null` y no hay cookie); `POST /api/v1/auth/refresh` y `POST /api/v1/auth/logout` (cookie + encabezado `X-Requested-By: sistema-comercial`).
- Reglas: 5 intentos fallidos por `(email normalizado, ip)` en 15 minutos → `429`, incluso con la contraseña correcta; el mismo `401 {"detail": "invalid_credentials"}` para email inexistente y contraseña errónea; comercio suspendido → `403 tenant_suspended`; membresía deshabilitada → `403 membership_disabled`; reuso de un refresh ya rotado **fuera** de la ventana de gracia (`refresh_reuse_grace_seconds`) → `401` y se revoca toda la familia; **dentro** de la ventana → `401` sin revocar la familia.

- [ ] **Step 1: Escribir los tests que fallan** en `test_auth_flow.py` (cliente `httpx.AsyncClient` con `ASGITransport`; usuarios y comercios creados con `admin_db`; `utcnow` controlable con `monkeypatch`):
  - `test_login_issues_access_token_and_httponly_refresh_cookie`: 200; cookie `refresh_token` con `HttpOnly`, `SameSite=strict` y `Path=/api/v1/auth`.
  - `test_login_normalizes_email` *(Review Focus 1)*: `"  ANA@Shop.COM "` inicia sesión para el usuario `ana@shop.com`.
  - `test_unknown_email_and_wrong_password_are_indistinguishable`: mismo status y cuerpo.
  - `test_password_over_128_chars_rejected_with_422`: y se verifica que `verify_password` no fue invocado (monkeypatch con contador); evita que el costo de Argon2 sea un vector de abuso.
  - `test_sixth_attempt_is_throttled`: 5 fallos y luego credenciales correctas → 429.
  - `test_multiple_memberships_require_tenant_selection`: sin `tenant_id`, `access_token` es `null`; con `tenant_id` válido, hay token; con `tenant_id` de un comercio ajeno → 403.
  - `test_suspended_tenant_and_disabled_membership_cannot_login`.
  - `test_refresh_requires_csrf_header`: sin `X-Requested-By` → 403.
  - `test_refresh_rotates_token`: el refresh devuelve nuevo access y nueva cookie; el token viejo ya no sirve fuera de la ventana de gracia.
  - `test_reuse_outside_grace_revokes_family`: tras reusar el token viejo a los 11 s, el token nuevo también falla (401).
  - `test_concurrent_refresh_within_grace_does_not_kill_session` *(Review Focus 3)*: reusar el token viejo a los 3 s da 401, pero el token nuevo sigue funcionando.
  - `test_logout_revokes_refresh_token`.
  - `test_login_logs_do_not_contain_password_or_full_email` (con `caplog`, en un login fallido y en uno exitoso: ni la contraseña enviada ni el email completo aparecen en ningún registro; el email se registra enmascarado, por ejemplo `a***@shop.com`).
- [ ] **Step 2: Ejecutar para verificar que fallan:** `uv run pytest tests/identity/test_auth_flow.py -v` → FAIL.
- [ ] **Step 3: Implementar `schemas.py`, `service.py` y `router.py`** con las firmas y reglas anteriores. El contexto del login usa `tenant_session(user_id=…)` para leer membresías; el refresh se busca por `token_hash` (tabla sin RLS). La cookie se emite con `secure=settings.cookie_secure`. Cada fallo y éxito de login se registra en `login_attempts`; `last_login_at` se actualiza al éxito.
- [ ] **Step 4: Ejecutar** `uv run pytest tests/identity -v` → PASS.
- [ ] **Step 5: Commit:** `git add -A && git commit -m "feat(auth): login, selección de comercio, refresh rotativo y logout"`.

---

### Task 6: Contexto de comercio, permisos y usuarios del comercio

**Files:**
- Create: `backend/app/core/{deps.py,audit.py}`, `backend/tests/identity/test_users_api.py`
- Modify: `backend/app/modules/identity/{schemas.py,router.py}`

**Interfaces:**
- Consumes: Tasks 2–5.
- Produces (`deps.py`): `@dataclass(frozen=True) Principal(user_id: UUID, tenant_id: UUID, role: Role, permissions: frozenset[Permission])`; `get_principal(authorization: Annotated[str | None, Header()] = None) -> Principal` (decodifica el access token y, en una `tenant_session`, comprueba que la membresía esté `active` y el comercio `active`; `401` si falta o es inválido, `403` si la membresía o el comercio no están activos); `require(*permissions: Permission)` → dependencia que devuelve `Principal` o lanza `403 forbidden`; `get_tenant_db(principal = Depends(get_principal)) -> AsyncIterator[AsyncSession]` (`tenant_session` con el comercio y el usuario del principal).
- Produces (`audit.py`): `write_audit(session: AsyncSession, *, tenant_id: UUID, actor_user_id: UUID | None, action: str, entity: str, entity_id: str, data: dict | None = None) -> None`.
- Produces (HTTP): `GET /api/v1/me` → `{user: {id, email}, tenant: {id, name}, role: Role, permissions: list[Permission]}` — `Role` y `Permission` van **tipados como enums** en el esquema (no como `str`) para que aparezcan en el OpenAPI y el frontend derive sus tipos de ahí (Task 10); `GET /api/v1/users` (`users.manage`) → membresías del comercio con `{membership_id, user_id, email, role, status}`; `POST /api/v1/users` (`users.manage`; `{email, password(10..128), role in ("admin","cashier")}`) crea usuario + membresía y devuelve `201` con la membresía; `PATCH /api/v1/users/{membership_id}` (`users.manage`; `{role?, status?}`). Reglas: email ya existente → `409`; no se puede deshabilitar ni degradar al último `owner` activo → `409`; membresía de otro comercio → `404`.

- [ ] **Step 1: Escribir los tests que fallan** en `test_users_api.py`:
  - `test_me_returns_role_and_permissions`: para un cajero devuelve exactamente `["cash.own","catalog.read","sales.create"]` (ordenados).
  - `test_cashier_and_admin_cannot_manage_users`: ambos reciben 403 en `GET /users`; el dueño recibe 200.
  - `test_owner_creates_user_and_audit_row_is_written`: 201, la membresía existe y hay una fila en `audit_log` con `action="user.created"` del comercio.
  - `test_duplicate_email_conflict`.
  - `test_owner_cannot_see_or_modify_other_tenant_memberships`: listar no incluye las de otro comercio; `PATCH` de una ajena → 404.
  - `test_cannot_disable_last_owner`.
  - `test_live_token_rejected_after_tenant_suspended` *(Review Focus 2)*: con un access token vigente, suspender el comercio (con `admin_db`) hace que la siguiente petición a `/me` dé 403.
  - `test_live_token_rejected_after_membership_disabled` *(Review Focus 2)*: ídem deshabilitando la membresía.
  - `test_missing_or_garbage_bearer_gives_401`.
  - `test_openapi_exposes_permission_enum`: `app.openapi()["components"]["schemas"]["Permission"]["enum"]` contiene exactamente los diez valores de `Permission`.
- [ ] **Step 2: Ejecutar para verificar que fallan:** `uv run pytest tests/identity/test_users_api.py -v` → FAIL.
- [ ] **Step 3: Implementar `deps.py`, `audit.py` y los endpoints** con las firmas anteriores; los endpoints de usuarios usan `Depends(require(Permission.users_manage))` y `get_tenant_db`.
- [ ] **Step 4: Ejecutar** `uv run pytest tests/identity -v` → PASS.
- [ ] **Step 5: Commit:** `git add -A && git commit -m "feat(identity): principal por petición, permisos por endpoint y gestión de usuarios del comercio"`.

---

### Task 7: CLI del operador de la plataforma

**Files:**
- Create: `backend/app/cli.py`, `backend/tests/identity/test_cli.py`

**Interfaces:**
- Consumes: `admin_session`, modelos, `hash_password`, `write_audit` (Tasks 2–6).
- Produces: `main(argv: list[str] | None = None) -> int` (código de salida `0` ok, `2` error de uso o de datos) con subcomandos `create-tenant --name N --slug S --owner-email E`, `suspend-tenant --slug S`, `reactivate-tenant --slug S`, `list-tenants`. La contraseña del dueño se pide con `getpass.getpass` (o `--password-stdin`); nunca por argumento. Ejecutable con `python -m app.cli`. Todas las acciones escriben `audit_log` con `actor_user_id=None`.

- [ ] **Step 1: Escribir los tests que fallan** (`getpass` monkeypatcheado):
  - `test_create_tenant_creates_tenant_owner_and_membership`: crea el comercio `active`, un usuario con la contraseña hasheada y una membresía `owner`; devuelve 0.
  - `test_create_tenant_duplicate_slug_returns_2`.
  - `test_create_tenant_with_existing_owner_email_reuses_user_and_adds_membership`.
  - `test_suspend_blocks_login_and_reactivate_restores_it` (usa el endpoint de login de Task 5).
  - `test_cli_actions_are_audited`: `tenant.created`, `tenant.suspended`, `tenant.reactivated`.
  - `test_list_tenants_shows_all_tenants` (con `capsys`).
- [ ] **Step 2: Ejecutar para verificar que fallan:** `uv run pytest tests/identity/test_cli.py -v` → FAIL.
- [ ] **Step 3: Implementar `main()`** con `argparse`; operaciones en una sola transacción de `admin_session`.
- [ ] **Step 4: Ejecutar** `uv run pytest tests/identity -v` → PASS.
- [ ] **Step 5: Commit:** `git add -A && git commit -m "feat(cli): alta, suspensión y reactivación de comercios por el operador"`.

---

### Task 8: Worker, imagen Docker y Compose completo

**Files:**
- Create: `backend/app/worker.py`, `backend/alembic/versions/0002_procrastinate.py`, `backend/Dockerfile`, `backend/tests/test_worker.py`
- Modify: `docker-compose.yml`

**Interfaces:**
- Consumes: `Settings`.
- Produces: `procrastinate_app: procrastinate.App` en `app/worker.py` (conector a `database_url`) y la tarea `ping() -> str` que devuelve `"pong"`.

- [ ] **Step 1: Escribir el test que falla** `test_worker.py::test_ping_task_is_executed_by_worker`: con la base de test migrada, se encola `ping` y se ejecuta un worker que procesa lo pendiente y termina; el trabajo queda en estado `succeeded`. Verificar los nombres exactos de la API de Procrastinate 3.12 en su documentación.
- [ ] **Step 2: Ejecutar para verificar que falla:** `uv run pytest tests/test_worker.py -v` → FAIL.
- [ ] **Step 3: Implementar `worker.py`** y la migración `0002_procrastinate.py`, que ejecuta el SQL de esquema de Procrastinate (`procrastinate.schema.SchemaManager.get_schema()`; confirmar el nombre en 3.12) con `op.execute`; `downgrade` elimina esos objetos.
- [ ] **Step 4: Ejecutar** `uv run pytest tests/test_worker.py tests/core/test_rls_coverage.py -v` → PASS (las tablas de Procrastinate no tienen `tenant_id`).
- [ ] **Step 5: Escribir `backend/Dockerfile`** (`python:3.13-slim`, `uv` copiado desde su imagen oficial, `uv sync --frozen --no-dev`, usuario no root, comando `uvicorn app.main:app --host 0.0.0.0 --port 8000 --proxy-headers`).
- [ ] **Step 6: Completar `docker-compose.yml`:** servicio `migrate` (perfil por defecto, corre `alembic upgrade head` con `DATABASE_OWNER_URL`), `api` (puerto `8100:8000`, `depends_on` `migrate` completado y `db` saludable, `DATABASE_URL` con `sc_app`) y `worker` (`procrastinate --app=app.worker.procrastinate_app worker`).
- [ ] **Step 7: Verificar el stack:** `docker compose up -d --build`; `curl -s localhost:8100/health` → `{"status":"ok"}`; `docker compose logs worker` muestra el worker iniciado; `docker compose down`.
- [ ] **Step 8: Commit:** `git add -A && git commit -m "feat(worker): worker Procrastinate, Dockerfile y Compose completo"`.

---

### Task 9: Contrato OpenAPI y cliente tipado en el frontend

**Files:**
- Create: `backend/scripts/export_openapi.py`, `backend/openapi.json`, `src/api/{client.ts,client.test.ts,query.ts,schema.d.ts}`
- Modify: `package.json` (scripts `gen:api`, `test`; campo `packageManager`; dependencias), `vite.config.ts` (proxy `/api` y bloque `test`), `src/main.tsx` (`QueryClientProvider`)

**Interfaces:**
- Consumes: endpoints de Tasks 5–6 vía OpenAPI.
- Produces: `tokenStore: { get(): string | null; set(token: string | null): void }`; `api` (`createClient<paths>({ baseUrl: "/api/v1" })` de `openapi-fetch`, con middleware que agrega `Authorization: Bearer …` y, ante un `401`, llama **una vez** a `refreshSession()` y reintenta); `refreshSession(): Promise<boolean>` (POST `/auth/refresh` con `credentials: "include"` y el encabezado `X-Requested-By: sistema-comercial`; guarda el nuevo token); `$api` (`createClient` de `openapi-react-query`) y `queryClient: QueryClient`.

- [ ] **Step 1: Escribir `backend/scripts/export_openapi.py`:** importa `create_app()`, escribe `app.openapi()` con claves ordenadas en `backend/openapi.json`. Ejecutar `uv run python scripts/export_openapi.py` y verificar que el archivo contiene `/api/v1/auth/login`.
- [ ] **Step 2: Instalar dependencias del frontend** (con el `PATH` de Global Constraints): `pnpm add @tanstack/react-query openapi-fetch openapi-react-query` y `pnpm add -D openapi-typescript vitest`. En `package.json` agregar `"packageManager": "pnpm@11.24.0"` (lo exige `pnpm/action-setup` en CI), `"gen:api": "openapi-typescript backend/openapi.json -o src/api/schema.d.ts"` y `"test": "vitest run"`. Ejecutar `pnpm gen:api`; verificar que `src/api/schema.d.ts` define `paths["/api/v1/auth/login"]` y `components["schemas"]["Permission"]`.
- [ ] **Step 3: Escribir el test que falla** `src/api/client.test.ts` (con `fetch` simulado): `test attaches bearer token when set`; `test refreshes once on 401 and retries the request` (la primera respuesta es 401, el refresh devuelve 200 con un token nuevo, el reintento usa el token nuevo y se hace **un solo** refresh); `test does not loop if refresh fails` (devuelve el 401 y `tokenStore.get()` queda `null`).
- [ ] **Step 4: Ejecutar para verificar que falla:** `pnpm test` → FAIL.
- [ ] **Step 5: Implementar `client.ts` y `query.ts`;** en `vite.config.ts` cambiar el import a `defineConfig` de `"vitest/config"` (el de `"vite"` no tipa `test`), agregar `server.proxy` (`/api` → `http://localhost:8100`) y `test: { environment: "node" }` (mantener el alias `@`); envolver `RouterProvider` con `QueryClientProvider` en `src/main.tsx`.
- [ ] **Step 6: Ejecutar** `pnpm test` → PASS; `pnpm build` compila; `pnpm -s typecheck | grep -E "^src/(api|auth|routes|components)/"` → sin salida.
- [ ] **Step 7: Commit:** `git add -A && git commit -m "feat(frontend): contrato OpenAPI, cliente tipado con refresh y TanStack Query"`.

---

### Task 10: Reglas de acceso por permiso sobre la navegación

La navegación vive en `src/components/navigation.ts` (el rediseño la separó del sidebar). Esta tarea le agrega el permiso que exige cada pantalla y deriva de ahí todas las reglas, para que menú, buscador, enlaces y guardas de ruta no puedan desincronizarse. Es lógica pura: se prueba sin navegador.

**Files:**
- Modify: `src/components/navigation.ts`
- Create: `src/auth/access.ts`, `src/auth/access.test.ts`

**Interfaces:**
- Consumes: `components["schemas"]["Permission"]` de `src/api/schema.d.ts` (Task 9).
- Produces (`navigation.ts`): `export type Permission = components["schemas"]["Permission"]`; `NavItem` gana el campo `permission: Permission`. Valores: `/dashboard`→`reports.view`, `/productos`→`catalog.manage`, `/ordenes-de-compra`→`purchasing.manage`, `/proveedores`→`catalog.manage`, `/clientes`→`catalog.manage`, `/caja`→`sales.create`, `/calculadora`→`catalog.manage`, `/reportes`→`reports.view`, `/configuracion`→`settings.manage`. `navSections`, `settingsItem` y `findNavItem` conservan su forma.
- Produces (`access.ts`): `canAccess(permissions: readonly Permission[], path: string): boolean` (busca el `NavItem` cuyo `to` es igual a `path` o es prefijo por segmento, es decir `path === to` o `path.startsWith(to + "/")`, entre `navSections` y `settingsItem`; ruta desconocida → `false`); `firstAllowedPath(permissions: readonly Permission[]): NavItem["to"] | null` (recorre `navSections` en orden y luego `settingsItem`); `visibleSections(permissions: readonly Permission[]): NavSection[]` (las secciones con solo los ítems permitidos, sin secciones vacías; `settingsItem` no va aquí).

- [ ] **Step 1: Escribir el test que falla** `src/auth/access.test.ts` (los permisos de cada rol se escriben a mano en el test, copiados de la tabla de la sección 6 del spec):
  - `cashier can only access /caja`: con `catalog.read, sales.create, cash.own`, `canAccess` es verdadero solo para `/caja`.
  - `cashier first allowed path is /caja`.
  - `cashier sees one section with one item`: `visibleSections` devuelve solo "Ventas" con únicamente "Caja" (ni Clientes ni Calculadora).
  - `admin can access everything except /configuracion`.
  - `owner can access every route and sees all four sections`.
  - `unknown path is denied` y `/cajas is not matched by /caja` (el prefijo es por segmento) y `/caja/123 is allowed for a cashier`.
  - `no permissions: first allowed path is null and no sections`.
  - `every nav item requires a permission the backend defines` (recorre `navSections` y `settingsItem` y comprueba que `permission` está en la lista de diez valores copiada del spec).
- [ ] **Step 2: Ejecutar para verificar que falla:** `pnpm test src/auth/access.test.ts` → FAIL.
- [ ] **Step 3: Agregar `permission` a cada `NavItem` en `navigation.ts` e implementar `access.ts`** con las firmas anteriores.
- [ ] **Step 4: Ejecutar** `pnpm test` → PASS; `pnpm exec eslint src/auth src/components/navigation.ts` → exit 0; `pnpm -s typecheck | grep -E "^src/(auth|components)/"` → sin salida.
- [ ] **Step 5: Commit:** `git add -A && git commit -m "feat(frontend): permisos por pantalla en navigation.ts y reglas de acceso"`.

---

### Task 11: Sesión, login, guardas de ruta y shell filtrado por permiso

**Files:**
- Create: `src/auth/{session.ts,session.test.ts,use-auth.ts,auth-provider.tsx}`, `src/routes/{login.tsx,_app.tsx}`, `src/routes/_app/` (se mueven aquí los nueve archivos de ruta actuales: `dashboard`, `productos`, `ordenes-de-compra`, `proveedores`, `clientes`, `caja`, `calculadora`, `reportes`, `configuracion`)
- Modify: `src/routes/__root.tsx`, `src/routes/index.tsx`, `src/components/sidebar.tsx`, `src/components/topbar.tsx`, `src/main.tsx`

**Interfaces:**
- Consumes: `api`, `tokenStore`, `refreshSession`, `queryClient` (Task 9); `canAccess`, `firstAllowedPath`, `visibleSections` (Task 10).
- Produces (`session.ts`, sin React, para poder probarlo en Vitest con `environment: "node"`): `type Me = components["schemas"]["MeResponse"]`; `type LoginResult = { kind: "ok"; me: Me } | { kind: "choose_tenant"; memberships: Membership[] } | { kind: "error"; code: "invalid_credentials" | "throttled" | "tenant_suspended" | "membership_disabled" | "unknown" }`; `bootstrapSession(): Promise<Me | null>` (intenta `refreshSession()` y, si tiene éxito, `GET /me`); `loginRequest(input: { email: string; password: string; tenant_id?: string }): Promise<LoginResult>` (200 → `queryClient.clear()` y luego `GET /me`; `access_token: null` → `choose_tenant` sin guardar token; 401 → `invalid_credentials`; 429 → `throttled`; 403 → el código del cuerpo); `logoutRequest(): Promise<void>` (POST `/auth/logout`; haga lo que haga la red, `tokenStore.set(null)` y `queryClient.clear()`).
- Produces (`use-auth.ts` y `auth-provider.tsx`, **archivos separados**: el eslint de `react-refresh` prohíbe exportar un componente y un hook en el mismo archivo fuera de `src/routes/` y `components/ui/`): `type AuthState = { status: "loading" | "anonymous" | "authenticated"; me: Me | null; can(permission: Permission): boolean; login(input): Promise<LoginResult>; logout(): Promise<void> }`; `useAuth(): AuthState`; `AuthProvider` (al montar llama a `bootstrapSession`).
- Produces (rutas): `__root.tsx` con `createRootRouteWithContext<{ auth: AuthState }>()`, que solo monta `ThemeProvider` y `Outlet`; su `NotFound` pasa a ser una pantalla centrada autónoma (sin sidebar) con un enlace a `/`. `login.tsx`: formulario de email y contraseña con los textos de error en español y, si el login devuelve `choose_tenant`, un selector de comercio que reenvía con `tenant_id`; si ya hay sesión, `beforeLoad` redirige a `firstAllowedPath`. `_app.tsx`: ruta de layout **sin segmento de URL** que contiene exactamente el shell actual (el `div.flex.h-screen` con `Sidebar`, `Topbar` y `<main className="min-h-0 flex-1 overflow-hidden"><Outlet/></main>`); su `beforeLoad` redirige a `/login` si no hay sesión y, si `canAccess` es falso para la ruta pedida, redirige a `firstAllowedPath` (o a `/login` si es `null`). `index.tsx` redirige a `firstAllowedPath` o a `/login`. Las rutas movidas a `src/routes/_app/` conservan sus URLs.
- Cambios en componentes: `sidebar.tsx` y `topbar.tsx` leen `useAuth()`. `SidebarContent` (que también usa el panel móvil del `Topbar`) renderiza `visibleSections(permissions)` y el ítem de configuración solo si `canAccess`; el logo y el enlace "Inicio" del `Topbar` apuntan a `/` (que ya redirige a lo que el rol puede ver, no al Dashboard); el pie del sidebar reemplaza la tarjeta "Sistema v2.0 / Mercado argentino" por una tarjeta con el nombre del comercio, el rol y un botón "Cerrar sesión" (mismas clases de tarjeta). El buscador `Ctrl+K` del `Topbar` arma sus grupos con `visibleSections` y suma "Configuración" solo si `canAccess`.
- Produces (`main.tsx`): componente `App` que, mientras `status === "loading"`, muestra un indicador de carga en vez del router; después monta `RouterProvider` con `context={{ auth }}` y llama a `router.invalidate()` cuando cambia `auth.me`.

- [ ] **Step 1: Escribir los tests que fallan** `src/auth/session.test.ts` (con `fetch` simulado, entorno node):
  - `login with a single membership stores the token and returns me`.
  - `login with several memberships returns choose_tenant and stores no token`.
  - `login maps 401 to invalid_credentials, 429 to throttled and 403 to the body code`.
  - `login clears the query cache before loading me` *(Review Focus 5)*: se precarga `queryClient` con una clave de otra sesión; tras `loginRequest` esa clave ya no existe.
  - `logout clears the token and the query cache even if the request fails` *(Review Focus 5)*.
  - `bootstrapSession returns null when refresh fails and me when it succeeds`.
- [ ] **Step 2: Ejecutar para verificar que fallan:** `pnpm test src/auth/session.test.ts` → FAIL.
- [ ] **Step 3: Implementar `session.ts`** con las firmas anteriores y ejecutar `pnpm test` → PASS.
- [ ] **Step 4: Implementar `use-auth.ts`, `auth-provider.tsx`, las rutas, los cambios en `sidebar.tsx` y `topbar.tsx`, y `main.tsx`** según las interfaces. Mover los nueve archivos con `git mv` a `src/routes/_app/` y regenerar `src/routeTree.gen.ts` con `pnpm build`; comprobar que cada archivo movido declara `createFileRoute("/_app/<ruta>")` (el plugin de TanStack Router lo reescribe al regenerar; si no, corregirlo a mano).
- [ ] **Step 5: Verificar calidad sin tocar la deuda previa:** `pnpm exec eslint src/api src/auth src/routes src/components/navigation.ts src/components/sidebar.tsx src/components/topbar.tsx src/main.tsx` → exit 0; `pnpm -s typecheck | grep -E "^src/(api|auth|routes|components)/"` → sin salida; `pnpm -s typecheck | grep -c "error TS"` → **≤ 87**; `pnpm build` compila.
- [ ] **Step 6: Verificación manual con la base real** (con el `PATH` de Global Constraints): `docker compose up -d db api worker`; crear un comercio y un cajero (`cd backend && uv run python -m app.cli create-tenant …` y, con el login del dueño, `POST /api/v1/users`); `pnpm dev`. Confirmar en el navegador: sin sesión, `/reportes` redirige a `/login`; el cajero entra y ve **solo** "Caja" en el menú, también en el menú móvil y en `Ctrl+K`; el logo y "Inicio" lo llevan a `/caja`; escribir `/reportes` a mano lo devuelve a `/caja`; el dueño ve los nueve ítems; "Cerrar sesión" vuelve a `/login`; entrar con otro usuario no muestra datos del anterior; recargar la página con sesión activa la mantiene; el modo claro y oscuro y el diseño del shell siguen iguales al actual.
- [ ] **Step 7: Ejecutar** `pnpm test && pnpm build` → PASS.
- [ ] **Step 8: Commit:** `git add -A && git commit -m "feat(frontend): login, sesión, guardas de ruta y shell filtrado por permisos"`.

---

### Task 12: Integración continua y prueba de aceptación

**Files:**
- Create: `.github/workflows/ci.yml`, `docs/dev-setup.md`, `backend/tests/test_acceptance.py`
- Modify: `README.md` (hoja de ruta con el orden nuevo y enlaces)

**Interfaces:**
- Consumes: todo lo anterior.

- [ ] **Step 1: Escribir el test que falla** `test_acceptance.py::test_two_tenants_end_to_end_isolation`: con `app.cli.main` se crean dos comercios (`tienda-a`, `tienda-b`), cada uno con su dueño; cada dueño crea un cajero por la API; se inicia sesión en los cuatro usuarios; se verifica que (a) el dueño A solo lista sus dos usuarios, (b) el cajero A recibe 403 en `GET /users`, (c) `/me` de cada uno informa su propio comercio, (d) suspender `tienda-a` con la CLI deja a ambos usuarios de A recibiendo 403 en su siguiente petición mientras B sigue operando, (e) ninguna respuesta de A contiene ids, emails ni nombres de B.
- [ ] **Step 2: Ejecutar para verificar que falla o pasa por la razón correcta:** `uv run pytest tests/test_acceptance.py -v`. Si pasa de inmediato, confirmar que cada aserción puede fallar (romper temporalmente una política y ver el fallo) antes de continuar.
- [ ] **Step 3: Escribir `.github/workflows/ci.yml`** con dos jobs. *backend*: servicio `postgres:18-alpine` que replica `docker/db/init/01-roles.sql` en un paso previo, `astral-sh/setup-uv`, `uv sync --frozen`, `ruff check`, `ruff format --check`, `mypy app`, `pytest`, y un paso que regenera `backend/openapi.json` y falla si hay diferencias (`git diff --exit-code`). *frontend*: `pnpm/action-setup` (toma la versión de `packageManager`), `actions/setup-node` con Node 24, `pnpm install --frozen-lockfile`, `pnpm gen:api` más `git diff --exit-code src/api/schema.d.ts`, `pnpm test`, `pnpm build`. Sin `typecheck` ni `lint` completos (ver Global Constraints).
- [ ] **Step 4: Escribir `docs/dev-setup.md`** (una página): requisitos (Docker, uv, pnpm y el `PATH` de nvm), comandos para levantar la base, correr migraciones, tests, CLI, frontend y regenerar tipos, y la tabla de puertos (5440, 8100, 3000).
- [ ] **Step 5: Actualizar `README.md`:** la hoja de ruta con el orden del spec (0 Fundaciones, 1 Catálogo y terceros, 2 Ventas y Caja, 3 Compras/reportes/calculadora/configuración, 4 Endurecimiento, 5 ARCA, 6 Mercado Pago), el estado del backend y el enlace a `docs/dev-setup.md`.
- [ ] **Step 6: Verificación final de la etapa:** `docker compose up -d --build`; `cd backend && uv run pytest` → todo PASS; `uv run ruff check . && uv run mypy app` limpios; `pnpm test && pnpm build` PASS; repetir la verificación manual de la Task 11; `pnpm -s typecheck | grep -c "error TS"` ≤ 87.
- [ ] **Step 7: Commit:** `git add -A && git commit -m "ci: pipeline de backend y frontend, prueba de aceptación y guía de desarrollo"`.
- [ ] **Step 8: Integrar.** Con la etapa verificada, mergear `etapa-0-fundaciones` a `main` (usar `superpowers:finishing-a-development-branch`; el merge y el push a `main` los confirma Agustín).

---

## Autorrevisión

- **Cobertura del spec (sección 13, etapa 0):** estructura del backend (T1), Docker Compose con api/worker/postgres (T1, T8), configuración (T1), Alembic (T2–3, T8), autenticación (T4–5), comercios y roles (T3, T6–7), RLS con sus pruebas (T2, T3, T12), integración continua (T12), tipos generados (T9), login y menú por rol en el frontend (T10–11). Del spec también: operador por CLI (T7), cookies y CSRF (T5), límite de intentos (T5), permisos en backend (T6), proxy de Vite y rutas protegidas por rol (T9, T11), pytest contra Postgres real (T1–2), pruebas de permisos por rol (T6).
- **Consistencia de nombres:** `tenant_session`, `admin_session`, `Principal`, `require`, `get_tenant_db`, `write_audit`, `IssuedSession`, `tokenStore`, `refreshSession`, `queryClient`, `canAccess`, `firstAllowedPath`, `visibleSections`, `Permission`, `Me`, `LoginResult`, `AuthState` se definen una vez y se usan igual en las tareas posteriores. `Permission` del frontend sale del esquema OpenAPI, que a su vez exige que la Task 6 tipe `/me` con el enum.
- **Cambios del 2026-12-05 cubiertos:** repo existente (T1 sin `git init`); `.env.example` versionable (T1); herramientas y puertos reales de la máquina (Global Constraints); deuda de `tsc` y `eslint` re-medida y con tope (Global Constraints, T9, T11, T12); frontend rediseñado (T10–11); `react-refresh` (T11, archivos separados); `packageManager` y Node 24 para CI (T9, T12); ARCA y Mercado Pago retirados del alcance (encabezado, Global Constraints).
- **Proporción:** el plan sigue siendo decisiones (archivos, firmas, valores y pruebas), sin cuerpos de funciones.
- **Decisiones que toma el plan y no estaban en el spec:** tablas `refresh_tokens` y `login_attempts` sin RLS (se consultan antes de conocer el comercio) con la lista `RLS_EXEMPT`; administración de usuarios del comercio por API con contraseña inicial fijada por el dueño (sin emails todavía); límite de 128 caracteres y mínimo de 10 para contraseñas; el permiso de cada pantalla vive en `navigation.ts`; el pie del sidebar pasa a mostrar comercio, rol y "Cerrar sesión" en lugar de "Sistema v2.0"; la pantalla "no encontrada" pasa a ser autónoma (sin sidebar); se limpia la caché de datos al entrar y salir.
