import re

from alembic import op

_IDENTIFIER = re.compile(r"^[a-z_][a-z0-9_]*$")

TENANT_CONDITION = "tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid"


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
