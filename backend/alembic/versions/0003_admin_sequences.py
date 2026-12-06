"""Privilegios de `sc_admin` sobre las secuencias, existentes y futuras.

Revision ID: 0003_admin_sequences
Revises: 0002_procrastinate
Create Date: 2026-12-06

`docker/db/init/01-roles.sql` da a `sc_admin` privilegios por defecto sobre las tablas que crea
`sc_owner`, pero no sobre sus secuencias, y solo se ejecuta al crear el volumen: sin esta
migración, la CLI del operador (sc_admin) no podría insertar en una tabla nueva con `serial` o
`bigserial`. Los privilegios por defecto se fijan aquí para que valgan también en bases ya
creadas.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0003_admin_sequences"
down_revision: str | None = "0002_procrastinate"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Secuencias sobre las que `0001_identity` ya otorga USAGE/SELECT a sc_admin: el downgrade de
# esta migración no las toca, para dejar el esquema como estaba en `0002_procrastinate`.
_GRANTED_BY_0001 = ("audit_log_id_seq", "login_attempts_id_seq")


def upgrade() -> None:
    op.execute(
        "ALTER DEFAULT PRIVILEGES FOR ROLE sc_owner IN SCHEMA public "
        "GRANT USAGE, SELECT ON SEQUENCES TO sc_admin"
    )
    op.execute("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO sc_admin")


def downgrade() -> None:
    op.execute(
        "ALTER DEFAULT PRIVILEGES FOR ROLE sc_owner IN SCHEMA public "
        "REVOKE USAGE, SELECT ON SEQUENCES FROM sc_admin"
    )
    keep = ", ".join(f"'{name}'" for name in _GRANTED_BY_0001)
    op.execute(
        f"""
        DO $$
        DECLARE
            seq record;
        BEGIN
            FOR seq IN
                SELECT quote_ident(c.relname) AS name
                  FROM pg_class c
                  JOIN pg_namespace n ON n.oid = c.relnamespace
                 WHERE n.nspname = 'public' AND c.relkind = 'S'
                   AND c.relname NOT IN ({keep})
            LOOP
                EXECUTE 'REVOKE USAGE, SELECT ON SEQUENCE public.' || seq.name || ' FROM sc_admin';
            END LOOP;
        END
        $$
        """
    )
