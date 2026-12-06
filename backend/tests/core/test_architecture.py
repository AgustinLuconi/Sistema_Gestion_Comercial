"""Reglas de dependencia entre paquetes, verificadas sobre el código fuente con `ast`."""

import ast
from collections.abc import Iterator
from pathlib import Path

APP_DIR = Path(__file__).resolve().parents[2] / "app"

# Archivos de un módulo que no pueden depender de la capa HTTP de otro módulo.
_INNER_LAYERS = {"service.py", "repository.py", "models.py"}


def _imported_modules(path: Path, root: Path) -> Iterator[str]:
    """Nombres absolutos que importa el archivo (`import x.y` y `from x.y import z`).

    `root` es el directorio que contiene el paquete `app`: los imports relativos se resuelven
    contra la ruta del archivo respecto de él.
    """
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                yield alias.name
        elif isinstance(node, ast.ImportFrom):
            if node.level:
                # Relativo: se resuelve contra el paquete del archivo.
                package = path.relative_to(root).with_suffix("").parts[: -node.level]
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


def _core_offenders(app_dir: Path) -> list[str]:
    """Imports de `app.modules` desde `app/core`."""
    root = app_dir.parent
    return [
        f"{path.relative_to(root)}: {name}"
        for path in sorted((app_dir / "core").rglob("*.py"))
        for name in _imported_modules(path, root)
        if _is_or_under(name, "app.modules")
    ]


def _router_offenders(app_dir: Path) -> list[str]:
    """Imports del `router` de otro módulo desde `service.py`, `repository.py` o `models.py`."""
    root = app_dir.parent
    modules = sorted(p for p in (app_dir / "modules").iterdir() if (p / "__init__.py").exists())
    offenders: list[str] = []
    for module_dir in modules:
        for path in sorted(module_dir.rglob("*.py")):
            if path.name not in _INNER_LAYERS:
                continue
            for name in _imported_modules(path, root):
                for other in modules:
                    if other != module_dir and _is_or_under(
                        name, f"app.modules.{other.name}.router"
                    ):
                        offenders.append(f"{path.relative_to(root)}: {name}")
    return offenders


def test_core_does_not_import_modules() -> None:
    assert list((APP_DIR / "core").rglob("*.py")), "no se encontraron archivos en app/core"
    offenders = _core_offenders(APP_DIR)
    assert offenders == [], f"app/core no puede importar app.modules: {offenders}"


def test_inner_layers_do_not_import_other_modules_routers() -> None:
    assert list((APP_DIR / "modules").glob("*/__init__.py")), "no hay módulos en app/modules"
    offenders = _router_offenders(APP_DIR)
    assert offenders == [], f"service/repository/models importan otro router: {offenders}"


def _write(path: Path, source: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(source, encoding="utf-8")


def test_import_scanner_resolves_absolute_and_relative_imports(tmp_path: Path) -> None:
    app = tmp_path / "app"
    service = app / "modules" / "sales" / "service.py"
    _write(
        service,
        "from app.modules.stock.router import stock_router\n"
        "import app.modules.catalog.router as r\n"
        "from ..customers import router\n"
        "from . import router as own_router\n",
    )
    names = set(_imported_modules(service, tmp_path))
    assert {
        "app.modules.stock.router",
        "app.modules.catalog.router",
        "app.modules.customers.router",
        "app.modules.sales.router",
    } <= names


def test_import_scanner_flags_synthetic_violations(tmp_path: Path) -> None:
    app = tmp_path / "app"
    _write(app / "core" / "__init__.py", "")
    _write(app / "core" / "ok.py", "from app.core.db import Base\nfrom . import clock\n")
    _write(app / "core" / "absolute.py", "from app import modules\n")
    _write(app / "core" / "relative.py", "from ..modules import identity\n")
    for module in ("sales", "stock"):
        _write(app / "modules" / module / "__init__.py", "")
        _write(app / "modules" / module / "router.py", "")
    # El propio router no cuenta; el de otro módulo sí, absoluto o relativo; y solo en las
    # capas internas (un router puede incluir otro router).
    _write(app / "modules" / "sales" / "service.py", "from . import router\n")
    _write(app / "modules" / "sales" / "models.py", "from ..stock import router\n")
    _write(app / "modules" / "stock" / "repository.py", "from app.modules.sales.router import x\n")
    _write(app / "modules" / "stock" / "router.py", "from app.modules.sales import router\n")

    assert _core_offenders(app) == [
        "app/core/absolute.py: app.modules",
        "app/core/relative.py: app.modules",
        "app/core/relative.py: app.modules.identity",
    ]
    assert _router_offenders(app) == [
        "app/modules/sales/models.py: app.modules.stock.router",
        "app/modules/stock/repository.py: app.modules.sales.router",
        "app/modules/stock/repository.py: app.modules.sales.router.x",
    ]
