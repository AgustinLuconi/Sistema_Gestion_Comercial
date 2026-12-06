from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from functools import lru_cache
from uuid import UUID

from sqlalchemy import MetaData, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.core.config import get_settings

NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


@lru_cache
def get_engine() -> AsyncEngine:
    """Motor de la aplicación: rol `sc_app` (sin BYPASSRLS, no dueño de las tablas)."""
    return create_async_engine(get_settings().database_url, pool_pre_ping=True)


@asynccontextmanager
async def tenant_session(
    *,
    tenant_id: UUID | None = None,
    user_id: UUID | None = None,
    engine: AsyncEngine | None = None,
) -> AsyncIterator[AsyncSession]:
    """Sesión transaccional con el contexto de comercio/usuario fijado para RLS.

    `set_config(..., true)` es local a la transacción: se descarta al terminar, así que el
    contexto no puede filtrarse a otra petición que reutilice la conexión del pool.
    Sin `tenant_id` la política de RLS no deja ver ninguna fila.
    """
    async with AsyncSession(engine or get_engine(), expire_on_commit=False) as session:
        async with session.begin():
            await session.execute(
                text(
                    "select set_config('app.tenant_id', :t, true), "
                    "set_config('app.user_id', :u, true)"
                ),
                {
                    "t": str(tenant_id) if tenant_id is not None else "",
                    "u": str(user_id) if user_id is not None else "",
                },
            )
            yield session


@asynccontextmanager
async def admin_session() -> AsyncIterator[AsyncSession]:
    """Sesión del rol `sc_admin` (BYPASSRLS). Solo para CLI y tests, nunca para la API."""
    engine = create_async_engine(get_settings().database_admin_url)
    try:
        async with AsyncSession(engine, expire_on_commit=False) as session:
            async with session.begin():
                yield session
    finally:
        await engine.dispose()
