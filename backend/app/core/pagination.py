"""Paginación de listados y escape del texto de búsqueda para `ILIKE`.

En un router: `params: Annotated[PageParams, Depends()]` (fuera de rango, FastAPI responde
`422`). En un repositorio:

    stmt = select(Product).where(...).order_by(Product.name, Product.id)
    items = (await session.scalars(paginate(stmt, params))).all()
    total = await total_count(session, stmt)

Búsqueda: `Product.name.ilike(f"%{escape_like(q)}%", escape="\\\\")`. Sin `escape_like`, una
búsqueda de `%` o `_` coincidiría con todo.
"""

from dataclasses import dataclass
from typing import Annotated, Any

from fastapi import Query
from pydantic import BaseModel
from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

DEFAULT_PAGE_SIZE = 50
MAX_PAGE_SIZE = 200


@dataclass(frozen=True)
class PageParams:
    """Página pedida: `page` ≥ 1 y `1 ≤ page_size ≤ 200` (50 por defecto)."""

    page: Annotated[int, Query(ge=1)] = 1
    page_size: Annotated[int, Query(ge=1, le=MAX_PAGE_SIZE)] = DEFAULT_PAGE_SIZE

    def __post_init__(self) -> None:
        # FastAPI ya valida la query; esto cubre la construcción directa (services, tests).
        if self.page < 1:
            raise ValueError("page debe ser >= 1")
        if not 1 <= self.page_size <= MAX_PAGE_SIZE:
            raise ValueError(f"page_size debe estar entre 1 y {MAX_PAGE_SIZE}")

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.page_size


class Page[T](BaseModel):
    """Respuesta paginada. `total` cuenta todas las filas del filtro, no solo las de la página."""

    items: list[T]
    total: int
    page: int
    page_size: int


def paginate[S: Select[Any]](stmt: S, params: PageParams) -> S:
    """Aplica `offset`/`limit` de la página. La consulta debe tener un orden total y estable."""
    return stmt.offset(params.offset).limit(params.page_size)


async def total_count(session: AsyncSession, stmt: Select[Any]) -> int:
    """Cantidad de filas de `stmt`, sin su orden ni su paginación."""
    unpaged = stmt.order_by(None).limit(None).offset(None)
    count = await session.scalar(select(func.count()).select_from(unpaged.subquery()))
    return count or 0


def escape_like(q: str) -> str:
    """Escapa `\\`, `%` y `_` para usarlos literalmente en `LIKE`/`ILIKE ... ESCAPE '\\'`."""
    return q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
