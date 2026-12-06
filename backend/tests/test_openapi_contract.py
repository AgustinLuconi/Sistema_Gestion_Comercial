from scripts.export_openapi import OPENAPI_PATH, render_openapi


def test_openapi_json_is_up_to_date() -> None:
    assert OPENAPI_PATH.read_text(encoding="utf-8") == render_openapi(), (
        "backend/openapi.json está desactualizado: ejecutar "
        "`uv run python scripts/export_openapi.py` y `pnpm gen:api`"
    )
