import uuid
from collections.abc import AsyncIterator

import pytest
from psycopg.errors import InsufficientPrivilege
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import get_settings
from app.core.db import tenant_session
from app.core.rls import tenant_rls_sql

TENANT_A = uuid.uuid4()
TENANT_B = uuid.uuid4()
USER = uuid.uuid4()


@pytest.fixture
async def rls_probe(migrated_db: None) -> AsyncIterator[None]:
    """Tabla de prueba creada por sc_owner con el helper de RLS; se elimina al terminar."""
    owner = create_async_engine(get_settings().database_owner_url, poolclass=NullPool)
    try:
        async with owner.begin() as conn:
            await conn.execute(text("drop table if exists rls_probe"))
            await conn.execute(
                text(
                    "create table rls_probe "
                    "(id uuid primary key, tenant_id uuid not null, note text)"
                )
            )
            for statement in tenant_rls_sql("rls_probe"):
                await conn.execute(text(statement))
        yield
    finally:
        async with owner.begin() as conn:
            await conn.execute(text("drop table if exists rls_probe"))
        await owner.dispose()


async def _insert(session, tenant_id: uuid.UUID, note: str = "x") -> None:  # type: ignore[no-untyped-def]
    await session.execute(
        text("insert into rls_probe (id, tenant_id, note) values (:id, :t, :n)"),
        {"id": uuid.uuid4(), "t": tenant_id, "n": note},
    )


async def test_session_sets_tenant_and_user_context(migrated_db: None) -> None:
    async with tenant_session(tenant_id=TENANT_A, user_id=USER) as session:
        tenant = await session.scalar(text("select current_setting('app.tenant_id', true)"))
        user = await session.scalar(text("select current_setting('app.user_id', true)"))
    assert tenant == str(TENANT_A)
    assert user == str(USER)


async def test_context_does_not_leak_between_sessions_on_same_connection(rls_probe: None) -> None:
    engine: AsyncEngine = create_async_engine(
        get_settings().database_url, pool_size=1, max_overflow=0
    )
    try:
        async with tenant_session(tenant_id=TENANT_A, engine=engine) as session:
            await _insert(session, TENANT_A)
            assert await session.scalar(text("select count(*) from rls_probe")) == 1
            pid_a = await session.scalar(text("select pg_backend_pid()"))
        async with engine.connect() as conn:
            # Misma conexion fisica, sin pasar por tenant_session: no debe quedar contexto.
            assert await conn.scalar(text("select pg_backend_pid()")) == pid_a
            raw_leak = await conn.scalar(text("select current_setting('app.tenant_id', true)"))
            raw_user = await conn.scalar(text("select current_setting('app.user_id', true)"))
            raw_count = await conn.scalar(text("select count(*) from rls_probe"))
        assert raw_leak in (None, "")
        assert raw_user in (None, "")
        assert raw_count == 0
        async with tenant_session(engine=engine) as session:
            pid_b = await session.scalar(text("select pg_backend_pid()"))
            leaked = await session.scalar(text("select current_setting('app.tenant_id', true)"))
            count = await session.scalar(text("select count(*) from rls_probe"))
        assert pid_a == pid_b, "las dos sesiones deben compartir la conexión física"
        assert leaked in (None, "")
        assert count == 0
    finally:
        await engine.dispose()


async def test_rls_helper_isolates_rows(rls_probe: None) -> None:
    async with tenant_session(tenant_id=TENANT_A) as session:
        await _insert(session, TENANT_A, "de A")
        notes = (await session.scalars(text("select note from rls_probe"))).all()
        assert notes == ["de A"]

    async with tenant_session(tenant_id=TENANT_B) as session:
        assert await session.scalar(text("select count(*) from rls_probe")) == 0

    async with tenant_session() as session:
        assert await session.scalar(text("select count(*) from rls_probe")) == 0

    with pytest.raises(DBAPIError) as excinfo:
        async with tenant_session(tenant_id=TENANT_B) as session:
            await _insert(session, TENANT_A, "ajena")
    assert isinstance(excinfo.value.orig, InsufficientPrivilege)

    async with tenant_session(tenant_id=TENANT_B) as session:
        result = await session.execute(text("update rls_probe set note = 'hackeado'"))
        assert result.rowcount == 0

    async with tenant_session(tenant_id=TENANT_A) as session:
        assert await session.scalar(text("select note from rls_probe")) == "de A"
