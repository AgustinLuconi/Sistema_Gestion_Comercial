"""Unit of Work: una transacción por operación, con el comercio y el usuario fijados para RLS.

Uso típico (en un service):

    async with unit_of_work(tenant_id=t, user_id=u) as uow:
        repo = ProductRepository(uow.session)
        ...
        await uow.commit()

Reglas:

- **El commit es explícito.** Si el bloque termina sin `commit()` (o por una excepción), la
  transacción se revierte. Un commit olvidado se ve en los tests: no queda nada escrito.
- **Al salir sin commit la sesión también queda cerrada para el uso** (igual que tras el
  commit): una referencia que escape del bloque no puede abrir otra transacción sin RLS.
- **Si el bloque termina con una excepción, esa es la que se propaga.** Un fallo del
  `rollback()` (por ejemplo, la conexión se cortó) se registra en el log y no la tapa.
- **Después de `commit()` la sesión queda cerrada para el uso.** `uow.session` y un segundo
  `commit()` lanzan `RuntimeError`. Además, la sesión subyacente recibe listeners de eventos
  (ver `_seal`) que lanzan `RuntimeError` al consultar o escribir; `session.add()` y
  `session.connection()` lanzan en cambio `InvalidRequestError` de SQLAlchemy. Así una
  referencia tomada antes (por ejemplo, un repositorio) tampoco puede usar otra transacción,
  que ya no tendría el contexto de RLS.
- `expire_on_commit=False` (de `tenant_session`): lo ya cargado sigue legible después de
  confirmar, para serializar la respuesta.
"""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any, NoReturn
from uuid import UUID

from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.db import tenant_session

logger = logging.getLogger(__name__)

_CLOSED = "la unidad de trabajo ya terminó: abrir otra para seguir usando la base"


def _closed(*_: Any) -> NoReturn:
    raise RuntimeError(_CLOSED)


class UnitOfWork:
    """Sesión de un comercio y usuario, con commit explícito y de un solo uso."""

    def __init__(self, session: AsyncSession, *, tenant_id: UUID, user_id: UUID) -> None:
        self._session = session
        self.tenant_id = tenant_id
        self.user_id = user_id
        self._committed = False
        self._closed = False

    @property
    def committed(self) -> bool:
        return self._committed

    @property
    def session(self) -> AsyncSession:
        if self._closed:
            raise RuntimeError(_CLOSED)
        return self._session

    async def commit(self) -> None:
        """Confirma la transacción. Después, usar la sesión lanza un error (ver arriba)."""
        if self._closed:
            raise RuntimeError(_CLOSED)
        await self._session.commit()
        self._committed = True
        self._close()

    def _close(self) -> None:
        """Marca la unidad como terminada y sella la sesión (idempotente)."""
        if not self._closed:
            self._closed = True
            _seal(self._session.sync_session)


def _seal(session: Session) -> None:
    """Impide que la sesión vuelva a ejecutar o a escribir tras el commit.

    `do_orm_execute` cubre toda consulta (también `text()`, `get()`, cargas diferidas y
    `refresh()`); `before_flush`, toda escritura; `after_begin`, el caso restante de pedir una
    conexión directa con `session.connection()`. Cada uno lanza `RuntimeError` antes de que se
    ejecute ninguna sentencia.
    """
    event.listen(session, "do_orm_execute", _closed)
    event.listen(session, "before_flush", _closed)
    event.listen(session, "after_begin", _closed)


@asynccontextmanager
async def unit_of_work(*, tenant_id: UUID, user_id: UUID) -> AsyncIterator[UnitOfWork]:
    """Abre `tenant_session` y entrega la unidad de trabajo; sin `commit()`, revierte."""
    async with tenant_session(tenant_id=tenant_id, user_id=user_id) as session:
        uow = UnitOfWork(session, tenant_id=tenant_id, user_id=user_id)
        try:
            yield uow
        except BaseException:
            if not uow.committed:
                try:
                    await session.rollback()
                except Exception:
                    # La excepción del bloque es la que importa: el fallo del rollback se
                    # registra y no la reemplaza (la conexión se descarta al cerrar la sesión).
                    logger.exception("uow.rollback_failed")
            uow._close()
            raise
        if not uow.committed:
            # Revierte aquí: si no, `tenant_session` confirmaría al salir sin error.
            await session.rollback()
        uow._close()
