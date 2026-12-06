from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.identity.models import AuditLog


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
