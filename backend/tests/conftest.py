import asyncio
import os
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from alembic import command
from tests.db_guard import assert_test_database

os.environ.setdefault("ENVIRONMENT", "test")
os.environ.setdefault("COOKIE_SECURE", "false")
os.environ.setdefault(
    "DATABASE_URL", "postgresql+psycopg://sc_app:sc_app_dev@localhost:5440/sistema_comercial_test"
)
os.environ.setdefault(
    "DATABASE_OWNER_URL",
    "postgresql+psycopg://sc_owner:sc_owner_dev@localhost:5440/sistema_comercial_test",
)
os.environ.setdefault(
    "DATABASE_ADMIN_URL",
    "postgresql+psycopg://sc_admin:sc_admin_dev@localhost:5440/sistema_comercial_test",
)
os.environ.setdefault("JWT_SECRET", "test-secret-only-for-tests-0123456789abcdef")

BACKEND_DIR = Path(__file__).resolve().parent.parent


@pytest.fixture(scope="session")
async def migrated_db() -> None:
    """Corre `alembic upgrade head` con sc_owner contra la base de test."""
    from app.core.config import get_settings

    assert_test_database(get_settings().database_owner_url)
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    # env.py arranca su propio event loop: se ejecuta fuera del loop de los tests.
    await asyncio.to_thread(command.upgrade, config, "head")


@pytest.fixture
async def admin_db(migrated_db: None) -> AsyncIterator[AsyncSession]:
    from app.core.config import get_settings

    assert_test_database(get_settings().database_admin_url)
    engine = create_async_engine(get_settings().database_admin_url, poolclass=NullPool)
    try:
        async with AsyncSession(engine, expire_on_commit=False) as session:
            yield session
    finally:
        await engine.dispose()


@pytest.fixture(autouse=True)
async def clean_db(migrated_db: None) -> None:
    """Trunca (con sc_admin) todas las tablas de `public` salvo alembic_version y Procrastinate."""
    from app.core.config import get_settings

    url = get_settings().database_admin_url
    assert_test_database(url)
    engine = create_async_engine(url, poolclass=NullPool)
    try:
        async with engine.begin() as conn:
            result = await conn.execute(
                text(
                    "select quote_ident(tablename) from pg_tables "
                    "where schemaname = 'public' and tablename <> 'alembic_version' "
                    "and tablename not like 'procrastinate\\_%'"
                )
            )
            tables = list(result.scalars())
            if tables:
                await conn.execute(
                    text(f"truncate table {', '.join(tables)} restart identity cascade")
                )
    finally:
        await engine.dispose()
