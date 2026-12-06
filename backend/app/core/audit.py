"""Registro de auditoría por comercio: el modelo `AuditLog` y `write_audit`.

Vive en `core` para que cualquier módulo pueda auditar sin depender de `identity`. La FK a
`tenants.id` se declara por nombre: el modelo `Tenant` no se importa. Las políticas de RLS y
los permisos de la tabla están en la migración `0001_identity`.
"""

import uuid
from collections.abc import Iterable, Mapping
from datetime import date, datetime
from decimal import Decimal
from enum import Enum
from typing import Any
from uuid import UUID

from sqlalchemy import BigInteger, DateTime, ForeignKey, Index, Text, Uuid, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.core.uow import UnitOfWork


class AuditLog(Base):
    __tablename__ = "audit_log"
    __table_args__ = (Index("ix_audit_log_tenant_id_created_at", "tenant_id", "created_at"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    # Comercio del evento. La CLI del operador escribe tenant_id=tenant.id; la columna admite NULL,
    # pero hoy ninguna acción lo deja vacío.
    tenant_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("tenants.id"))
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    action: Mapped[str] = mapped_column(Text, nullable=False)
    entity: Mapped[str] = mapped_column(Text, nullable=False)
    entity_id: Mapped[str] = mapped_column(Text, nullable=False)
    data: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


def _json_value(value: Any) -> Any:
    """Valor apto para JSONB. `Decimal` va como texto para no perder escala ni precisión."""
    if isinstance(value, Enum):
        value = value.value
    if isinstance(value, Decimal | UUID):
        return str(value)
    if isinstance(value, datetime | date):
        return value.isoformat()
    return value


def changed_fields(
    old: Mapping[str, Any], new: Mapping[str, Any], fields: Iterable[str]
) -> dict[str, dict[str, Any]]:
    """Diff para `write_audit(data=...)`: `{"campo": {"old": ..., "new": ...}}` de lo que cambió.

    Solo mira `fields` (así un dato que no debe ir al registro no entra por accidente). Cada
    campo tiene que estar en los dos mapeos: un nombre mal escrito da `KeyError` en vez de
    pasar como "sin cambios". Los `Decimal` se comparan por valor (`30` == `30.0000`).
    """
    diff: dict[str, dict[str, Any]] = {}
    for field in fields:
        before, after = old[field], new[field]
        if before != after:
            diff[field] = {"old": _json_value(before), "new": _json_value(after)}
    return diff


async def write_audit(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    actor_user_id: UUID | None,
    action: str,
    entity: str,
    entity_id: str,
    data: dict[str, Any] | None = None,
) -> None:
    """Agrega una fila a `audit_log` en la transacción de `session`.

    Se confirma o se descarta junto con el cambio que registra. La política de RLS exige que
    `tenant_id` sea el comercio fijado en la sesión. `data` nunca debe llevar contraseñas ni
    tokens.
    """
    session.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=actor_user_id,
            action=action,
            entity=entity,
            entity_id=entity_id,
            data=data or {},
        )
    )
    # Inserta ya: una violación de RLS aparece aquí y no al confirmar.
    await session.flush()


async def audit_event(
    uow: UnitOfWork,
    action: str,
    entity: str,
    entity_id: UUID,
    data: dict[str, Any] | None = None,
    *,
    actor: UUID | None = None,
) -> None:
    """`write_audit` en la transacción de la unidad de trabajo, con su comercio.

    El autor es `actor` o, si no se indica, el usuario de la unidad de trabajo.
    """
    await write_audit(
        uow.session,
        tenant_id=uow.tenant_id,
        actor_user_id=actor if actor is not None else uow.user_id,
        action=action,
        entity=entity,
        entity_id=str(entity_id),
        data=data,
    )
