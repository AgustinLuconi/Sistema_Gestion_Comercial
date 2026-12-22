import asyncio

from sqlalchemy import pool
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import create_async_engine

from alembic import context
from app.core import audit as _audit_models  # noqa: F401 (registra audit_log)
from app.core.config import get_settings
from app.core.db import Base
from app.modules.catalog import models as _catalog_models  # noqa: F401 (registra las tablas)
from app.modules.identity import models as _identity_models  # noqa: F401 (registra las tablas)
from app.modules.inventory import models as _inventory_models  # noqa: F401 (registra las tablas)
from app.modules.parties import models as _parties_models  # noqa: F401 (registra las tablas)
from app.modules.purchasing import models as _purchasing_models  # noqa: F401 (registra las tablas)
from app.modules.sales import models as _sales_models  # noqa: F401 (registra las tablas)

target_metadata = Base.metadata


def _include_name(name: str | None, type_: str, parent_names: object) -> bool:
    # Con `version_table_schema="public"` el autogenerate no reconoce su propia tabla de
    # versiones y propone borrarla: se la excluye de la comparación. Las tablas
    # `procrastinate_*` las crea el esquema de Procrastinate (migración `0002_procrastinate`), no
    # los modelos: sin excluirlas, `alembic check` propondría borrarlas.
    if type_ != "table" or name is None:
        return True
    return name != "alembic_version" and not name.startswith("procrastinate_")


def _configure(**kwargs: object) -> None:
    context.configure(
        target_metadata=target_metadata,
        compare_type=True,
        include_name=_include_name,
        version_table_schema="public",
        **kwargs,  # type: ignore[arg-type]
    )


def run_migrations_offline() -> None:
    _configure(url=get_settings().database_owner_url, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def _run_sync(connection: Connection) -> None:
    _configure(connection=connection)
    with context.begin_transaction():
        context.run_migrations()


async def run_migrations_online() -> None:
    engine = create_async_engine(get_settings().database_owner_url, poolclass=pool.NullPool)
    async with engine.connect() as connection:
        await connection.run_sync(_run_sync)
    await engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    asyncio.run(run_migrations_online())
