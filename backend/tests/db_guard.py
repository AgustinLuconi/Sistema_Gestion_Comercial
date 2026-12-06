from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncConnection


def assert_test_database(url: str) -> None:
    """Aborta si la base de la URL no termina en `_test`.

    `clean_db` trunca todas las tablas: nunca debe correr contra una base real, por ejemplo
    si hay una `DATABASE_*_URL` exportada en el shell del desarrollador.
    """
    database = make_url(url).database or ""
    if not database.endswith("_test"):
        raise RuntimeError(
            f"Los tests destructivos solo pueden correr contra una base cuyo nombre termine en "
            f"'_test'; la URL apunta a '{database}'. Revisá las variables DATABASE_*_URL."
        )


async def truncate_public_tables(conn: AsyncConnection) -> None:
    """Trunca las tablas de `public` salvo alembic_version y Procrastinate.

    Sin `RESTART IDENTITY`: exige ser dueño de las secuencias y sc_admin no lo es.
    """
    result = await conn.execute(
        text(
            "select quote_ident(tablename) from pg_tables "
            "where schemaname = 'public' and tablename <> 'alembic_version' "
            "and tablename not like 'procrastinate\\_%'"
        )
    )
    tables = list(result.scalars())
    if tables:
        await conn.execute(text(f"truncate table {', '.join(tables)} cascade"))
