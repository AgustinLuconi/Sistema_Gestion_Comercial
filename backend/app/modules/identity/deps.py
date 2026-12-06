"""Contexto de cada petición autenticada: quién es, en qué comercio y qué puede hacer.

El access token solo identifica al usuario (`sub`) y al comercio (`tid`). Rol y permisos salen
de la membresía en la base en cada petición, junto con el estado de usuario, membresía y
comercio: un cambio de rol, una membresía deshabilitada o un comercio suspendido rigen desde la
siguiente petición, aunque el token siga vigente.
"""

import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from typing import Annotated
from uuid import UUID

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import tenant_session
from app.core.permissions import Permission, Role, permissions_for
from app.core.security import InvalidTokenError, decode_access_token
from app.core.uow import UnitOfWork, unit_of_work
from app.modules.identity import service

logger = logging.getLogger(__name__)

_BEARER = "bearer"


@dataclass(frozen=True)
class Principal:
    user_id: UUID
    tenant_id: UUID
    role: Role
    permissions: frozenset[Permission]


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def _forbidden(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)


async def get_principal(authorization: Annotated[str | None, Header()] = None) -> Principal:
    """Decodifica el access token y comprueba, en la base, usuario, membresía y comercio activos.

    `401` sin token, con un token inválido o vencido, o si el usuario ya no está activo o no es
    miembro del comercio del token; `403` si el comercio está suspendido o la membresía
    deshabilitada.
    """
    if not authorization:
        raise _unauthorized("not_authenticated")
    scheme, _, token = authorization.partition(" ")
    token = token.strip()
    if scheme.lower() != _BEARER or not token:
        raise _unauthorized("not_authenticated")
    try:
        claims = decode_access_token(token)
    except InvalidTokenError:
        raise _unauthorized("invalid_token") from None

    async with tenant_session(tenant_id=claims.tenant_id, user_id=claims.user_id) as session:
        try:
            role = await service.active_role(session, claims.user_id, claims.tenant_id)
        except (service.InvalidCredentials, service.NotAMember):
            error = _unauthorized("invalid_token")
        except service.TenantSuspended:
            error = _forbidden("tenant_suspended")
        except service.MembershipDisabled:
            error = _forbidden("membership_disabled")
        else:
            return Principal(
                user_id=claims.user_id,
                tenant_id=claims.tenant_id,
                role=role,
                permissions=permissions_for(role),
            )
    logger.info(
        "auth.principal_rejected user_id=%s tenant_id=%s reason=%s",
        claims.user_id,
        claims.tenant_id,
        error.detail,
    )
    raise error


def require(*permissions: Permission) -> Callable[..., Awaitable[Principal]]:
    """Dependencia que exige todos los permisos dados; `403 forbidden` si falta alguno.

    Sin permisos sería una dependencia que siempre pasa: se rechaza al declararla.
    """
    if not permissions:
        raise ValueError("require() necesita al menos un permiso")
    required = frozenset(permissions)

    async def dependency(principal: Annotated[Principal, Depends(get_principal)]) -> Principal:
        if not required <= principal.permissions:
            logger.info(
                "auth.forbidden user_id=%s tenant_id=%s missing=%s",
                principal.user_id,
                principal.tenant_id,
                ",".join(sorted(required - principal.permissions)),
            )
            raise _forbidden("forbidden")
        return principal

    return dependency


async def get_tenant_db(
    principal: Annotated[Principal, Depends(get_principal)],
) -> AsyncIterator[AsyncSession]:
    """Sesión transaccional con el comercio y el usuario del principal fijados para RLS.

    Usarla con `TenantDB` (alcance `function`): así la transacción se confirma antes de enviar
    la respuesta y un error al confirmar no queda oculto tras un `2xx` ya enviado.
    """
    async with tenant_session(tenant_id=principal.tenant_id, user_id=principal.user_id) as session:
        yield session


TenantDB = Annotated[AsyncSession, Depends(get_tenant_db, scope="function")]


async def get_uow(
    principal: Annotated[Principal, Depends(get_principal)],
) -> AsyncIterator[UnitOfWork]:
    """Unidad de trabajo con el comercio y el usuario del principal (ver `app.core.uow`).

    El service confirma con `uow.commit()`; si no lo hace, o si hay un error, se revierte. Con
    `UowDep` (alcance `function`) la transacción termina antes de enviar la respuesta.
    """
    async with unit_of_work(tenant_id=principal.tenant_id, user_id=principal.user_id) as uow:
        yield uow


UowDep = Annotated[UnitOfWork, Depends(get_uow, scope="function")]
