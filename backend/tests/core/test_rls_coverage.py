from collections.abc import AsyncIterator

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import get_settings
from app.core.rls import tenant_rls_sql
from tests.db_guard import assert_test_database

# Tablas de `public` que NO llevan RLS, con el motivo. Agregar una tabla aquí exige justificarla.
RLS_EXEMPT = {
    # Global: el login la consulta por email antes de saber a qué comercio se entra.
    "users",
    # El refresh se busca por `token_hash` antes de conocer el comercio; tiene `tenant_id`
    # solo para reconstruir la sesión. Nunca se expone por endpoints.
    "refresh_tokens",
    # Se registra antes de autenticar (el comercio todavía no existe en el contexto).
    "login_attempts",
}

# Tablas sin columna `tenant_id` que igualmente deben tener RLS.
RLS_REQUIRED_WITHOUT_TENANT_ID = {
    # La tabla de comercios en sí: se filtra por `id` y por las membresías del usuario.
    "tenants",
}

# Tablas cuyas políticas pueden filtrar por usuario además de por comercio: `tenants` y
# `memberships` se consultan al iniciar sesión, antes de elegir comercio.
USER_SCOPED_TABLES = {"tenants", "memberships"}

TENANT_SETTING = "app.tenant_id"
USER_SETTING = "app.user_id"


async def rls_violations(conn: AsyncConnection | AsyncSession) -> dict[str, str]:
    """Tablas de negocio con RLS incompleto o con alguna política que no filtra por contexto.

    Una tabla de negocio (con `tenant_id`, o `tenants`) necesita RLS activo y forzado, y:
    - toda política (USING y WITH CHECK, cuando existen) referencia `app.tenant_id` (o
      `app.user_id` en `tenants` y `memberships`): las políticas permisivas se combinan con
      OR, así que una sola `USING (true)` anula el aislamiento aunque haya otra correcta;
    - salvo en `tenants` y `memberships`, al menos una política tiene USING y WITH CHECK con
      `app.tenant_id`.
    Devuelve `{tabla: motivo}`; vacío si todo está bien.
    """
    result = await conn.execute(
        text(
            """
            select c.relname,
                   c.relrowsecurity,
                   c.relforcerowsecurity,
                   coalesce(
                     (select json_agg(json_build_object(
                               'name', p.policyname, 'qual', p.qual, 'with_check', p.with_check))
                        from pg_policies p
                       where p.schemaname = 'public' and p.tablename = c.relname),
                     '[]'::json) as policies
              from pg_class c
              join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public'
               and c.relkind in ('r', 'p')
               and (c.relname = any(:extra)
                    or exists (select 1 from pg_attribute a
                                where a.attrelid = c.oid and a.attname = 'tenant_id'
                                  and not a.attisdropped))
            """
        ),
        {"extra": list(RLS_REQUIRED_WITHOUT_TENANT_ID)},
    )
    violations: dict[str, str] = {}
    for row in result:
        name = row.relname
        if name in RLS_EXEMPT:
            continue
        if not (row.relrowsecurity and row.relforcerowsecurity):
            violations[name] = f"rowsecurity={row.relrowsecurity}, force={row.relforcerowsecurity}"
            continue
        policies = row.policies
        if not policies:
            violations[name] = "sin políticas"
            continue
        allowed: tuple[str, ...] = (
            (TENANT_SETTING, USER_SETTING) if name in USER_SCOPED_TABLES else (TENANT_SETTING,)
        )
        loose = [
            p["name"]
            for p in policies
            for expr in (p["qual"], p["with_check"])
            if expr is not None and not any(setting in expr for setting in allowed)
        ]
        if loose:
            violations[name] = f"políticas sin filtro de contexto: {sorted(set(loose))}"
            continue
        if name not in USER_SCOPED_TABLES and not any(
            TENANT_SETTING in (p["qual"] or "") and TENANT_SETTING in (p["with_check"] or "")
            for p in policies
        ):
            violations[name] = f"ninguna política con USING y WITH CHECK sobre {TENANT_SETTING}"
    return violations


async def test_every_tenant_table_has_strict_rls(admin_db: AsyncSession) -> None:
    tables = set(
        (
            await admin_db.scalars(
                text(
                    "select tablename from pg_tables where schemaname = 'public' "
                    "and tablename = any(:t)"
                ),
                {"t": ["tenants", "memberships", "audit_log"]},
            )
        ).all()
    )
    # Evita que el test pase en vacío (por ejemplo, si las migraciones no corrieron).
    assert tables == {"tenants", "memberships", "audit_log"}

    violations = await rls_violations(admin_db)
    assert violations == {}, f"Tablas de negocio sin RLS estricto: {violations}"


@pytest.fixture
async def owner_tx(migrated_db: None) -> AsyncIterator[AsyncConnection]:
    """Conexión de sc_owner dentro de una transacción que siempre se revierte."""
    url = get_settings().database_owner_url
    assert_test_database(url)
    engine = create_async_engine(url, poolclass=NullPool)
    try:
        async with engine.connect() as conn:
            transaction = await conn.begin()
            try:
                yield conn
            finally:
                await transaction.rollback()
    finally:
        await engine.dispose()


_PROBE = "rls_probe"


async def _create_probe(conn: AsyncConnection, policies: list[str]) -> None:
    await conn.execute(text(f"create table {_PROBE} (id int primary key, tenant_id uuid)"))
    await conn.execute(text(f"alter table {_PROBE} enable row level security"))
    await conn.execute(text(f"alter table {_PROBE} force row level security"))
    for statement in policies:
        await conn.execute(text(statement))


async def test_rls_check_accepts_tenant_isolation_policy(owner_tx: AsyncConnection) -> None:
    await _create_probe(owner_tx, [s for s in tenant_rls_sql(_PROBE) if s.startswith("CREATE")])
    assert _PROBE not in await rls_violations(owner_tx)


@pytest.mark.parametrize(
    "policies",
    [
        pytest.param([f"create policy open on {_PROBE} using (true)"], id="using-true"),
        pytest.param(
            [f"create policy open on {_PROBE} using (true) with check (true)"],
            id="using-and-check-true",
        ),
        pytest.param(
            [
                *(s for s in tenant_rls_sql(_PROBE) if s.startswith("CREATE")),
                f"create policy open_read on {_PROBE} for select using (true)",
            ],
            id="tenant-policy-plus-using-true",
        ),
        pytest.param(
            [
                f"create policy read_only on {_PROBE} for select "
                "using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)"
            ],
            id="no-with-check",
        ),
        pytest.param([], id="no-policies"),
    ],
)
async def test_rls_check_flags_loose_policies(
    owner_tx: AsyncConnection, policies: list[str]
) -> None:
    await _create_probe(owner_tx, policies)
    assert _PROBE in await rls_violations(owner_tx)


async def test_rls_check_flags_table_without_forced_rls(owner_tx: AsyncConnection) -> None:
    await owner_tx.execute(text(f"create table {_PROBE} (id int primary key, tenant_id uuid)"))
    await owner_tx.execute(text(f"alter table {_PROBE} enable row level security"))
    for statement in tenant_rls_sql(_PROBE):
        if statement.startswith("CREATE"):
            await owner_tx.execute(text(statement))
    assert _PROBE in await rls_violations(owner_tx)
