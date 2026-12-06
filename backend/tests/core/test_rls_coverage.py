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

# Expresión que guarda Postgres (deparse en `pg_policies`) para la condición de
# `app.core.rls.tenant_rls_sql`. La comparación es exacta: una búsqueda de subcadena dejaba
# pasar `true OR …`, `… IS NULL OR …` o la columna equivocada. Si una versión nueva de
# Postgres la escribe distinto, `test_canonical_matches_postgres_deparse` lo marca.
CANONICAL = "(tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)"
_CANONICAL_USER = "(user_id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid)"

# `tenants` y `memberships` (migración 0001) filtran también por usuario, para elegir comercio
# al iniciar sesión: no admiten una regla genérica y se comparan contra esta foto exacta de
# `{política: (permissive, cmd, qual, with_check)}`.
EXACT_POLICIES: dict[str, dict[str, tuple[str, str, str | None, str | None]]] = {
    "tenants": {
        "tenant_select": (
            "PERMISSIVE",
            "SELECT",
            "((id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) "
            "OR (id IN ( SELECT m.tenant_id\n"
            "   FROM memberships m\n"
            "  WHERE (m.user_id = (NULLIF(current_setting('app.user_id'::text, true), "
            "''::text))::uuid))))",
            None,
        ),
    },
    "memberships": {
        "membership_select": (
            "PERMISSIVE",
            "SELECT",
            f"({CANONICAL} OR {_CANONICAL_USER})",
            None,
        ),
        "membership_insert": ("PERMISSIVE", "INSERT", None, CANONICAL),
        "membership_update": ("PERMISSIVE", "UPDATE", CANONICAL, CANONICAL),
        "membership_delete": ("PERMISSIVE", "DELETE", CANONICAL, None),
    },
}


def _is_canonical(policy: dict[str, str | None]) -> bool:
    """Política permisiva que solo deja ver y escribir filas del comercio del contexto."""
    if policy["cmd"] == "INSERT":
        return policy["qual"] is None and policy["with_check"] == CANONICAL
    return policy["qual"] == CANONICAL and policy["with_check"] in (None, CANONICAL)


async def rls_violations(conn: AsyncConnection | AsyncSession) -> dict[str, str]:
    """Tablas de negocio con RLS incompleto o con alguna política que no filtra por comercio.

    Una tabla de negocio (con `tenant_id`, o `tenants`) necesita RLS activo y forzado, y:
    - `tenants` y `memberships`: exactamente las políticas de `EXACT_POLICIES`;
    - las demás: toda política PERMISSIVE con USING (y WITH CHECK, si lo tiene) igual a
      `CANONICAL` (las permisivas se combinan con OR: una sola floja anula el aislamiento), y
      al menos una `FOR ALL` con ambas expresiones. Las RESTRICTIVE solo pueden quitar filas.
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
                               'name', p.policyname, 'permissive', p.permissive, 'cmd', p.cmd,
                               'qual', p.qual, 'with_check', p.with_check))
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
        policies: list[dict[str, str | None]] = row.policies
        if name in EXACT_POLICIES:
            actual = {
                str(p["name"]): (p["permissive"], p["cmd"], p["qual"], p["with_check"])
                for p in policies
            }
            if actual != EXACT_POLICIES[name]:
                violations[name] = f"políticas distintas de las esperadas: {actual}"
            continue
        permissive = [p for p in policies if p["permissive"] == "PERMISSIVE"]
        loose = sorted(str(p["name"]) for p in permissive if not _is_canonical(p))
        if loose:
            violations[name] = f"políticas permisivas que no son la canónica: {loose}"
        elif not any(
            p["cmd"] == "ALL" and p["qual"] == CANONICAL and p["with_check"] == CANONICAL
            for p in permissive
        ):
            violations[name] = "ninguna política FOR ALL con USING y WITH CHECK canónicos"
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
_TENANT = "nullif(current_setting('app.tenant_id', true), '')::uuid"


def _tenant_policies() -> list[str]:
    return [s for s in tenant_rls_sql(_PROBE) if s.startswith("CREATE")]


async def _create_probe(conn: AsyncConnection, policies: list[str]) -> None:
    await conn.execute(text(f"create table {_PROBE} (id uuid primary key, tenant_id uuid)"))
    await conn.execute(text(f"alter table {_PROBE} enable row level security"))
    await conn.execute(text(f"alter table {_PROBE} force row level security"))
    for statement in policies:
        await conn.execute(text(statement))


async def test_canonical_matches_postgres_deparse(owner_tx: AsyncConnection) -> None:
    """`CANONICAL` es lo que Postgres guarda para la política de `tenant_rls_sql`."""
    await _create_probe(owner_tx, _tenant_policies())
    row = (
        await owner_tx.execute(
            text(
                "select permissive, cmd, qual, with_check from pg_policies "
                "where schemaname = 'public' and tablename = :t"
            ),
            {"t": _PROBE},
        )
    ).one()
    assert tuple(row) == ("PERMISSIVE", "ALL", CANONICAL, CANONICAL)


@pytest.mark.parametrize(
    "extra",
    [
        pytest.param([], id="tenant-isolation"),
        pytest.param(
            [f"create policy ins on {_PROBE} for insert with check (tenant_id = {_TENANT})"],
            id="plus-canonical-insert",
        ),
        pytest.param(
            [f"create policy sel on {_PROBE} for select using (tenant_id = {_TENANT})"],
            id="plus-canonical-select",
        ),
        pytest.param(
            [f"create policy narrow on {_PROBE} as restrictive using (true)"],
            id="plus-restrictive",
        ),
    ],
)
async def test_rls_check_accepts_tenant_isolation_policy(
    owner_tx: AsyncConnection, extra: list[str]
) -> None:
    await _create_probe(owner_tx, [*_tenant_policies(), *extra])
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
            [*_tenant_policies(), f"create policy open_read on {_PROBE} for select using (true)"],
            id="tenant-policy-plus-using-true",
        ),
        pytest.param(
            [f"create policy read_only on {_PROBE} for select using (tenant_id = {_TENANT})"],
            id="no-with-check",
        ),
        pytest.param([], id="no-policies"),
        pytest.param(
            [
                f"create policy p on {_PROBE} using (true or tenant_id = {_TENANT}) "
                f"with check (tenant_id = {_TENANT})"
            ],
            id="or-true",
        ),
        pytest.param(
            [
                f"create policy p on {_PROBE} "
                "using (current_setting('app.tenant_id', true) is null "
                f"or tenant_id = {_TENANT}) with check (tenant_id = {_TENANT})"
            ],
            id="is-null-or",
        ),
        pytest.param(
            [f"create policy p on {_PROBE} using (id = {_TENANT}) with check (id = {_TENANT})"],
            id="wrong-column",
        ),
        pytest.param(
            [f"create policy p on {_PROBE} using (tenant_id = {_TENANT}) with check (true)"],
            id="check-true",
        ),
    ],
)
async def test_rls_check_flags_loose_policies(
    owner_tx: AsyncConnection, policies: list[str]
) -> None:
    await _create_probe(owner_tx, policies)
    assert _PROBE in await rls_violations(owner_tx)


async def test_rls_check_flags_table_without_forced_rls(owner_tx: AsyncConnection) -> None:
    await owner_tx.execute(text(f"create table {_PROBE} (id uuid primary key, tenant_id uuid)"))
    await owner_tx.execute(text(f"alter table {_PROBE} enable row level security"))
    for statement in _tenant_policies():
        await owner_tx.execute(text(statement))
    assert _PROBE in await rls_violations(owner_tx)


async def test_rls_check_flags_changed_policy_on_exact_tables(owner_tx: AsyncConnection) -> None:
    """Una política extra (aunque parezca correcta) en `memberships` rompe la foto exacta."""
    await owner_tx.execute(
        text(
            "create policy membership_extra on memberships for select "
            f"using (tenant_id = {_TENANT})"
        )
    )
    assert "memberships" in await rls_violations(owner_tx)
