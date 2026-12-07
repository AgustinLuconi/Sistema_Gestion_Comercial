"""Ayudas comunes a los repositorios de los módulos: bloqueo de filas y claves duplicadas.

    stmt = with_row_lock(select(Product).where(...), lock)   # FOR SHARE / FOR UPDATE opcional
    await flush_unique(session, {PRODUCT_SKU_INDEX})          # DuplicateKey si viola ese índice

Cada módulo pasa los nombres de sus índices únicos conocidos: una violación de otro índice o
restricción sigue siendo un `IntegrityError` (un error de programación, no un `409`).
"""

from collections.abc import Collection
from typing import Any, Literal

from sqlalchemy import Select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

# Bloqueo de fila opcional al leer: `share` (FOR SHARE) para referenciarla sin que se borre en el
# medio; `update` (FOR UPDATE) para cambiarla o borrarla sin que nadie la toque en el medio.
RowLock = Literal["share", "update"]


class DuplicateKey(Exception):
    """Violación de un índice único conocido; `index` es el nombre del índice."""

    def __init__(self, index: str) -> None:
        super().__init__(index)
        self.index = index


def with_row_lock[T: Select[Any]](stmt: T, lock: RowLock | None) -> T:
    """`stmt` con `FOR SHARE` o `FOR UPDATE` según `lock`; sin cambios si es `None`.

    Con bloqueo, además, `populate_existing`: si la fila ya estaba cargada en la sesión (leída
    antes sin bloqueo), el ORM conservaría esa copia vieja aunque la consulta trajera la
    vigente; así se reemplaza por la que se acaba de bloquear (sin esto, un saldo leído antes
    de bloquear se pisaría con un cálculo hecho sobre el valor viejo). Con el autoflush activo
    (lo normal) los cambios pendientes se envían antes de la consulta y no se pierden; solo
    dentro de un bloque `no_autoflush` reemplazar la copia descartaría cambios sin enviar.
    """
    if lock is None:
        return stmt
    return stmt.with_for_update(read=lock == "share").execution_options(populate_existing=True)


def constraint_name(exc: IntegrityError) -> str | None:
    """Nombre de la restricción o índice que violó la sentencia, si el driver lo informa."""
    diag = getattr(exc.orig, "diag", None)
    name = getattr(diag, "constraint_name", None)
    return name if isinstance(name, str) else None


async def flush_unique(session: AsyncSession, unique_indexes: Collection[str]) -> None:
    """`flush` que traduce la violación de uno de `unique_indexes` a `DuplicateKey`."""
    try:
        await session.flush()
    except IntegrityError as exc:
        name = constraint_name(exc)
        if name is not None and name in unique_indexes:
            raise DuplicateKey(name) from exc
        raise
