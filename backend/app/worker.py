"""Worker de tareas en segundo plano (Procrastinate sobre PostgreSQL).

Se ejecuta con `procrastinate --app=app.worker.procrastinate_app worker`. Usa las credenciales
de `sc_app` (`DATABASE_URL`): las tablas de Procrastinate no llevan `tenant_id` ni RLS, y los
privilegios por defecto de `sc_owner` ya dan a `sc_app` lo necesario para operarlas.
"""

import procrastinate
from sqlalchemy.engine import make_url

from app.core.config import get_settings


def _conninfo(database_url: str) -> str:
    """Convierte la URL de SQLAlchemy (`postgresql+psycopg://`) a la que entiende psycopg."""
    return make_url(database_url).set(drivername="postgresql").render_as_string(hide_password=False)


procrastinate_app = procrastinate.App(
    connector=procrastinate.PsycopgConnector(conninfo=_conninfo(get_settings().database_url)),
    import_paths=["app.worker"],
)


@procrastinate_app.task(name="ping")
def ping() -> str:
    return "pong"
