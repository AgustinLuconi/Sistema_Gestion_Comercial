import asyncio
from pathlib import Path

from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from alembic import command
from app.core.config import get_settings
from tests.db_guard import assert_test_database

BACKEND_DIR = Path(__file__).resolve().parents[2]

IDENTITY_TABLES = {
    "tenants",
    "users",
    "memberships",
    "refresh_tokens",
    "login_attempts",
    "audit_log",
}
IDENTITY_SEQUENCES = {"audit_log_id_seq", "login_attempts_id_seq"}


async def _public_objects() -> tuple[set[str], int, int]:
    """Tablas y secuencias de `public` (salvo alembic_version) y cantidad de políticas."""
    engine = create_async_engine(get_settings().database_owner_url, poolclass=NullPool)
    try:
        async with engine.connect() as conn:
            relations = set(
                (
                    await conn.scalars(
                        text(
                            "select c.relname from pg_class c "
                            "join pg_namespace n on n.oid = c.relnamespace "
                            "where n.nspname = 'public' and c.relkind in ('r', 'p', 'S') "
                            "and c.relname <> 'alembic_version'"
                        )
                    )
                ).all()
            )
            policies = await conn.scalar(
                text("select count(*) from pg_policies where schemaname = 'public'")
            )
            version_rows = await conn.scalar(text("select count(*) from alembic_version"))
    finally:
        await engine.dispose()
    return relations, policies or 0, version_rows or 0


async def test_upgrade_downgrade_roundtrip(migrated_db: None) -> None:
    assert_test_database(get_settings().database_owner_url)
    config = Config(str(BACKEND_DIR / "alembic.ini"))

    # env.py arranca su propio event loop: se ejecuta fuera del loop de los tests.
    await asyncio.to_thread(command.downgrade, config, "base")
    relations, policies, version_rows = await _public_objects()
    assert relations & (IDENTITY_TABLES | IDENTITY_SEQUENCES) == set()
    assert policies == 0
    assert version_rows == 0

    await asyncio.to_thread(command.upgrade, config, "head")
    relations, policies, version_rows = await _public_objects()
    assert IDENTITY_TABLES | IDENTITY_SEQUENCES <= relations
    assert policies > 0
    assert version_rows == 1
