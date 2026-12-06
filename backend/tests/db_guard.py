from sqlalchemy.engine import make_url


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
