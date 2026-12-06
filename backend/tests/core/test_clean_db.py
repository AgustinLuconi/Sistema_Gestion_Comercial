from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import get_settings
from tests.db_guard import truncate_public_tables


async def test_truncate_handles_identity_columns(migrated_db: None) -> None:
    """Regresion: sc_admin no es dueño de las secuencias de identidad de tablas ajenas."""
    settings = get_settings()
    owner = create_async_engine(settings.database_owner_url, poolclass=NullPool)
    admin = create_async_engine(settings.database_admin_url, poolclass=NullPool)
    try:
        async with owner.begin() as conn:
            await conn.execute(text("drop table if exists identity_probe"))
            await conn.execute(
                text(
                    "create table identity_probe "
                    "(id bigint generated always as identity primary key)"
                )
            )
            await conn.execute(text("insert into identity_probe default values"))
        async with admin.begin() as conn:
            await truncate_public_tables(conn)
            assert await conn.scalar(text("select count(*) from identity_probe")) == 0
    finally:
        async with owner.begin() as conn:
            await conn.execute(text("drop table if exists identity_probe"))
        await owner.dispose()
        await admin.dispose()
