"""Esquema de Procrastinate (cola de tareas en PostgreSQL).

Revision ID: 0002_procrastinate
Revises: 0001_identity
Create Date: 2026-12-06

Las tablas, tipos y funciones `procrastinate_*` no llevan `tenant_id` ni RLS: son
infraestructura global. Quedan a nombre de `sc_owner`, y los privilegios por defecto de
`docker/db/init/01-roles.sql` dan a `sc_app` SELECT/INSERT/UPDATE/DELETE sobre las tablas y
USAGE/SELECT sobre las secuencias; las funciones son ejecutables por PUBLIC.
"""

from collections.abc import Sequence

from procrastinate.schema import SchemaManager

from alembic import op

revision: str = "0002_procrastinate"
down_revision: str | None = "0001_identity"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_DROP_ALL = """
DO $$
DECLARE
    obj record;
BEGIN
    DROP TABLE IF EXISTS procrastinate_events, procrastinate_periodic_defers,
        procrastinate_jobs, procrastinate_workers CASCADE;
    FOR obj IN
        SELECT p.oid::regprocedure AS signature
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname LIKE 'procrastinate\\_%%'
    LOOP
        EXECUTE 'DROP FUNCTION IF EXISTS ' || obj.signature || ' CASCADE';
    END LOOP;
    DROP TYPE IF EXISTS procrastinate_job_to_defer_v2, procrastinate_lock_mode,
        procrastinate_job_event_type,
        procrastinate_job_status CASCADE;
END;
$$;
"""


def upgrade() -> None:
    # El driver interpreta `%` como parámetro: se escapa igual que hace Procrastinate.
    op.get_bind().exec_driver_sql(SchemaManager.get_schema().replace("%", "%%"))


def downgrade() -> None:
    op.get_bind().exec_driver_sql(_DROP_ALL)
