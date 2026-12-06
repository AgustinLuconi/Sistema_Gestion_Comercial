import re

from alembic import op

_IDENTIFIER = re.compile(r"^[a-z_][a-z0-9_]*$")

# Comercio y usuario del contexto de la transacción; NULL si no están fijados, de modo que
# cualquier comparación contra ellos es falsa y la política no deja ver filas.
CURRENT_TENANT_ID = "NULLIF(current_setting('app.tenant_id', true), '')::uuid"
CURRENT_USER_ID = "NULLIF(current_setting('app.user_id', true), '')::uuid"

TENANT_CONDITION = f"tenant_id = {CURRENT_TENANT_ID}"


def tenant_rls_sql(table: str) -> list[str]:
    """Sentencias que activan RLS (ENABLE + FORCE) y la política de aislamiento por comercio."""
    if not _IDENTIFIER.fullmatch(table):
        raise ValueError(f"Nombre de tabla inválido: {table!r}")
    return [
        f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY",
        f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY",
        f"CREATE POLICY tenant_isolation ON {table} "
        f"USING ({TENANT_CONDITION}) WITH CHECK ({TENANT_CONDITION})",
    ]


def enable_tenant_rls(table: str) -> None:
    """Para usar dentro de una migración de Alembic."""
    for statement in tenant_rls_sql(table):
        op.execute(statement)
