"""Exporta el contrato OpenAPI de la app a backend/openapi.json (claves ordenadas).

No necesita base de datos ni secretos reales: el esquema no depende de la configuración.
"""

import json
import os
import sys
from pathlib import Path

# Permite ejecutarlo como `python scripts/export_openapi.py` (sys.path[0] sería scripts/).
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

# `app.main` crea la app al importarse; se dan valores ficticios si no hay entorno.
_DUMMY = "postgresql+psycopg://u:p@localhost:5440/x"
os.environ.setdefault("DATABASE_URL", _DUMMY)
os.environ.setdefault("DATABASE_OWNER_URL", _DUMMY)
os.environ.setdefault("DATABASE_ADMIN_URL", _DUMMY)
os.environ.setdefault("JWT_SECRET", "openapi-export-only-0123456789abcdef0123")

from app.core.config import get_settings  # noqa: E402
from app.main import create_app  # noqa: E402

OPENAPI_PATH = Path(__file__).resolve().parent.parent / "openapi.json"


def render_openapi() -> str:
    settings = get_settings().model_copy(update={"environment": "development"})
    spec = create_app(settings).openapi()
    return json.dumps(spec, sort_keys=True, indent=2, ensure_ascii=False) + "\n"


def main() -> None:
    OPENAPI_PATH.write_text(render_openapi(), encoding="utf-8")


if __name__ == "__main__":
    main()
