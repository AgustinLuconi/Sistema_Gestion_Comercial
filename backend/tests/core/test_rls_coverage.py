from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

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


async def test_every_tenant_table_has_enabled_forced_rls_and_policy(admin_db: AsyncSession) -> None:
    result = await admin_db.execute(
        text(
            """
            select c.relname,
                   c.relrowsecurity,
                   c.relforcerowsecurity,
                   (select count(*) from pg_policies p
                     where p.schemaname = 'public' and p.tablename = c.relname) as policies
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
    tables = {row.relname: row for row in result}

    # Evita que el test pase en vacío (por ejemplo, si las migraciones no corrieron).
    assert {"tenants", "memberships", "audit_log"} <= tables.keys()

    missing = [
        f"{name} (rowsecurity={row.relrowsecurity}, force={row.relforcerowsecurity}, "
        f"policies={row.policies})"
        for name, row in sorted(tables.items())
        if name not in RLS_EXEMPT
        and not (row.relrowsecurity and row.relforcerowsecurity and row.policies > 0)
    ]
    assert missing == [], f"Tablas con tenant_id sin RLS completo: {missing}"
