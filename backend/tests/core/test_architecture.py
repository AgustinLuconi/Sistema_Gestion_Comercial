"""Reglas de dependencia entre paquetes, verificadas sobre el código fuente con `ast`."""

import ast
from collections.abc import Iterator
from pathlib import Path

APP_DIR = Path(__file__).resolve().parents[2] / "app"
MODULES_DIR = APP_DIR / "modules"

# Archivos de un módulo que no pueden depender de la capa HTTP de otro módulo.
_INNER_LAYERS = {"service.py", "repository.py", "models.py"}


def _imported_modules(path: Path) -> Iterator[str]:
    """Nombres absolutos que importa el archivo (`import x.y` y `from x.y import z`)."""
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                yield alias.name
        elif isinstance(node, ast.ImportFrom):
            if node.level:
                # Relativo: se resuelve contra el paquete del archivo.
                package = path.relative_to(APP_DIR.parent).with_suffix("").parts[: -node.level]
                base = ".".join(package)
                module = f"{base}.{node.module}" if node.module else base
            else:
                module = node.module or ""
            yield module
            # `from app.modules.x import router` importa el submódulo `router`.
            for alias in node.names:
                yield f"{module}.{alias.name}"


def _is_or_under(name: str, prefix: str) -> bool:
    return name == prefix or name.startswith(prefix + ".")


def test_core_does_not_import_modules() -> None:
    files = sorted((APP_DIR / "core").rglob("*.py"))
    assert files, "no se encontraron archivos en app/core"

    offenders = [
        f"{path.relative_to(APP_DIR.parent)}: {name}"
        for path in files
        for name in _imported_modules(path)
        if _is_or_under(name, "app.modules")
    ]
    assert offenders == [], f"app/core no puede importar app.modules: {offenders}"


def test_inner_layers_do_not_import_other_modules_routers() -> None:
    modules = sorted(p for p in MODULES_DIR.iterdir() if (p / "__init__.py").exists())
    assert modules, "no se encontraron módulos en app/modules"

    offenders: list[str] = []
    for module_dir in modules:
        for path in sorted(module_dir.rglob("*.py")):
            if path.name not in _INNER_LAYERS:
                continue
            for name in _imported_modules(path):
                for other in modules:
                    if other == module_dir:
                        continue
                    if _is_or_under(name, f"app.modules.{other.name}.router"):
                        offenders.append(f"{path.relative_to(APP_DIR.parent)}: {name}")
    assert offenders == [], f"service/repository/models importan otro router: {offenders}"


def test_import_scanner_sees_router_imports(tmp_path: Path) -> None:
    source = tmp_path / "service.py"
    source.write_text(
        "from app.modules.sales import router\n"
        "from app.modules.stock.router import stock_router\n"
        "import app.modules.catalog.router as r\n",
        encoding="utf-8",
    )
    names = set(_imported_modules(source))
    assert "app.modules.sales.router" in names
    assert "app.modules.stock.router" in names
    assert "app.modules.catalog.router" in names
