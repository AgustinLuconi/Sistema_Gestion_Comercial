"""Identidad: login con límite de intentos, selección de comercio, sesiones rotativas y
gestión de los usuarios de un comercio.

`users`, `refresh_tokens` y `login_attempts` no tienen RLS: se consultan antes de conocer el
comercio. Las políticas de `memberships` y `tenants` no filtran por estado, así que cada
consulta de este módulo exige por su cuenta membresía y comercio `active`.

Todas las marcas de tiempo que se comparan salen de `utcnow` (nombre de este módulo, para que
los tests puedan mover el reloj).
"""

import asyncio
import logging
import secrets
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from uuid import UUID, uuid4

from psycopg.errors import UniqueViolation
from pwdlib.exceptions import PwdlibError
from sqlalchemy import func, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import write_audit
from app.core.clock import utcnow
from app.core.config import get_settings
from app.core.db import tenant_session
from app.core.permissions import Role
from app.core.security import (
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    verify_password,
)
from app.modules.identity.models import LoginAttempt, Membership, RefreshToken, Tenant, User

logger = logging.getLogger(__name__)

MAX_FAILED_ATTEMPTS = 5
ATTEMPT_WINDOW = timedelta(minutes=15)
_ACTIVE = "active"
_USER_AGENT_MAX_LENGTH = 512

# Hash Argon2id válido de una contraseña aleatoria que nadie conoce. Con un email inexistente
# se verifica contra él: mismo trabajo y mismo tiempo de respuesta que con uno existente.
_DUMMY_PASSWORD_HASH = hash_password(secrets.token_urlsafe(32))
_ARGON2ID_PREFIX = "$argon2id$"


class AuthError(Exception):
    """Base de los errores de autenticación (el router los traduce a respuestas HTTP)."""


class InvalidCredentials(AuthError):
    pass


class TooManyAttempts(AuthError):
    pass


class TenantSuspended(AuthError):
    pass


class MembershipDisabled(AuthError):
    pass


class NotAMember(AuthError):
    """El usuario no pertenece al comercio pedido (o el comercio no existe: no se distingue)."""


class InvalidRefresh(AuthError):
    pass


@dataclass(frozen=True)
class MembershipInfo:
    tenant_id: UUID
    tenant_name: str
    role: Role


@dataclass(frozen=True)
class IssuedSession:
    access_token: str = field(repr=False)
    expires_in: int
    refresh_token: str = field(repr=False)


@dataclass(frozen=True)
class LoginResult:
    """`session` es `None` cuando hay varias membresías activas y no se eligió comercio."""

    memberships: list[MembershipInfo]
    session: IssuedSession | None


def normalize_email(raw: str) -> str:
    return raw.strip().lower()


def mask_email(email: str) -> str:
    """`ana@shop.com` -> `a***@shop.com`: lo único que se registra de un email."""
    local, at, domain = email.partition("@")
    if not at or not local:
        return "***"
    return f"{local[0]}***@{domain}"


def _check_password(password: str, stored_hash: str | None) -> tuple[bool, bool]:
    """Devuelve (coincide, hash_corrupto). Siempre hace exactamente una verificación Argon2id.

    Sin usuario, o con un hash guardado que no es Argon2id bien formado, se verifica contra el
    hash de relleno: mismo tiempo y mismo resultado (fallo) que una contraseña errónea, y nunca
    llega a `verify_password` un hash que la haga lanzar.
    """
    if stored_hash is None:
        verify_password(password, _DUMMY_PASSWORD_HASH)
        return False, False
    if not stored_hash.startswith(_ARGON2ID_PREFIX):
        verify_password(password, _DUMMY_PASSWORD_HASH)
        return False, True
    try:
        return verify_password(password, stored_hash), False
    except PwdlibError:
        # Prefijo correcto pero cuerpo inválido (por ejemplo, truncado).
        verify_password(password, _DUMMY_PASSWORD_HASH)
        return False, True


async def authenticate(email: str, password: str, *, ip: str) -> User:
    """Verifica credenciales con límite de intentos fallidos por (email normalizado, ip).

    Email inexistente, contraseña errónea y usuario inactivo dan el mismo `InvalidCredentials`
    y hacen el mismo trabajo (una verificación Argon2id). Cada intento verificado queda en
    `login_attempts`; los bloqueados por el límite no se registran ni se verifican.
    """
    normalized = normalize_email(email)
    async with tenant_session() as session:
        # Serializa los intentos de la misma clave: sin el candado, N peticiones simultáneas
        # pasarían todas el conteo antes de que se registre el primer fallo.
        await session.execute(
            text("select pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": f"login|{normalized}|{ip}"},
        )
        now = utcnow()
        failures = await session.scalar(
            select(func.count())
            .select_from(LoginAttempt)
            .where(
                LoginAttempt.email == normalized,
                LoginAttempt.ip == ip,
                LoginAttempt.succeeded.is_(False),
                LoginAttempt.created_at > now - ATTEMPT_WINDOW,
            )
        )
        throttled = (failures or 0) >= MAX_FAILED_ATTEMPTS
        authenticated: User | None = None
        if not throttled:
            user = await session.scalar(select(User).where(func.lower(User.email) == normalized))
            # Argon2 consume CPU: fuera del event loop.
            matches, corrupt = await asyncio.to_thread(
                _check_password, password, user.password_hash if user is not None else None
            )
            if corrupt and user is not None:
                logger.error("auth.corrupt_password_hash user_id=%s", user.id)
            if matches and user is not None and user.is_active:
                authenticated = user
                user.last_login_at = now
            session.add(
                LoginAttempt(
                    email=normalized, ip=ip, succeeded=authenticated is not None, created_at=now
                )
            )

    if throttled:
        logger.warning("auth.login_throttled email=%s", mask_email(normalized))
        raise TooManyAttempts
    if authenticated is None:
        logger.info("auth.login_failed email=%s", mask_email(normalized))
        raise InvalidCredentials
    logger.info("auth.login_succeeded user_id=%s", authenticated.id)
    return authenticated


async def list_active_memberships(user_id: UUID) -> list[MembershipInfo]:
    """Membresías activas del usuario en comercios activos, ordenadas por nombre de comercio."""
    async with tenant_session(user_id=user_id) as session:
        rows = await session.execute(
            select(Membership.tenant_id, Tenant.name, Membership.role)
            .join(Tenant, Tenant.id == Membership.tenant_id)
            .where(
                Membership.user_id == user_id,
                Membership.status == _ACTIVE,
                Tenant.status == _ACTIVE,
            )
            .order_by(Tenant.name, Tenant.id)
        )
        return [MembershipInfo(tenant_id, name, Role(role)) for tenant_id, name, role in rows]


async def _inactive_membership_error(user_id: UUID) -> AuthError:
    """Motivo por el que un usuario sin membresías activas no puede entrar a ningún comercio."""
    async with tenant_session(user_id=user_id) as session:
        rows = (
            await session.execute(
                select(Membership.status, Tenant.status)
                .join(Tenant, Tenant.id == Membership.tenant_id)
                .where(Membership.user_id == user_id)
            )
        ).all()
    if any(tenant_status != _ACTIVE for _, tenant_status in rows):
        return TenantSuspended()
    if any(membership_status != _ACTIVE for membership_status, _ in rows):
        return MembershipDisabled()
    return NotAMember()


async def active_role(session: AsyncSession, user_id: UUID, tenant_id: UUID) -> Role:
    """Rol del usuario en el comercio; exige usuario, membresía y comercio activos.

    La sesión debe tener fijado `user_id` (la política de RLS deja ver sus membresías). La usan
    el login, la rotación de refresh y `get_principal` en cada petición autenticada.
    """
    row = (
        await session.execute(
            select(Membership.role, Membership.status, Tenant.status, User.is_active)
            .join(Tenant, Tenant.id == Membership.tenant_id)
            .join(User, User.id == Membership.user_id)
            .where(Membership.user_id == user_id, Membership.tenant_id == tenant_id)
        )
    ).one_or_none()
    if row is None:
        raise NotAMember
    role, membership_status, tenant_status, user_is_active = row
    if not user_is_active:
        raise InvalidCredentials
    if tenant_status != _ACTIVE:
        raise TenantSuspended
    if membership_status != _ACTIVE:
        raise MembershipDisabled
    return Role(role)


def _new_refresh_row(
    *, user_id: UUID, tenant_id: UUID, family_id: UUID, now: datetime, user_agent: str | None
) -> tuple[str, RefreshToken]:
    plain, token_hash = generate_refresh_token()
    row = RefreshToken(
        user_id=user_id,
        tenant_id=tenant_id,
        family_id=family_id,
        token_hash=token_hash,
        created_at=now,
        expires_at=now + timedelta(days=get_settings().refresh_token_days),
        user_agent=user_agent[:_USER_AGENT_MAX_LENGTH] if user_agent else None,
    )
    return plain, row


def _issue(*, user_id: UUID, tenant_id: UUID, role: Role, refresh_plain: str) -> IssuedSession:
    return IssuedSession(
        access_token=create_access_token(user_id=user_id, tenant_id=tenant_id, role=role),
        expires_in=get_settings().access_token_minutes * 60,
        refresh_token=refresh_plain,
    )


async def start_session(user: User, tenant_id: UUID, *, user_agent: str | None) -> IssuedSession:
    """Abre una sesión (nueva familia de refresh tokens) en un comercio del usuario."""
    async with tenant_session(user_id=user.id) as session:
        role = await active_role(session, user.id, tenant_id)
        plain, row = _new_refresh_row(
            user_id=user.id,
            tenant_id=tenant_id,
            family_id=uuid4(),
            now=utcnow(),
            user_agent=user_agent,
        )
        session.add(row)
    logger.info("auth.session_started user_id=%s tenant_id=%s", user.id, tenant_id)
    return _issue(user_id=user.id, tenant_id=tenant_id, role=role, refresh_plain=plain)


async def login(
    email: str,
    password: str,
    *,
    ip: str,
    tenant_id: UUID | None,
    user_agent: str | None,
) -> LoginResult:
    """Autentica y, si el comercio queda determinado (uno solo o elegido), abre la sesión."""
    user = await authenticate(email, password, ip=ip)
    memberships = await list_active_memberships(user.id)
    if tenant_id is None:
        if len(memberships) > 1:
            return LoginResult(memberships=memberships, session=None)
        if not memberships:
            raise await _inactive_membership_error(user.id)
        tenant_id = memberships[0].tenant_id
    issued = await start_session(user, tenant_id, user_agent=user_agent)
    return LoginResult(memberships=memberships, session=issued)


async def _lock_family(session: AsyncSession, family_id: UUID) -> None:
    """Serializa rotaciones y revocaciones de una misma familia hasta el fin de la transacción.

    El candado de fila del token no alcanza: una revocación (`UPDATE ... WHERE family_id`) solo
    ve las filas de su instantánea, así que un hijo insertado por una rotación en curso con otro
    token de la familia quedaría vivo. Con este candado, la sentencia siguiente arranca después
    de que la otra transacción confirme y su instantánea ya incluye al hijo.
    """
    await session.execute(
        text("select pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"family|{family_id}"},
    )


async def _revoke_family(session: AsyncSession, family_id: UUID, now: datetime) -> None:
    await _lock_family(session, family_id)
    await session.execute(
        update(RefreshToken)
        .where(RefreshToken.family_id == family_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now)
        .execution_options(synchronize_session=False)
    )


async def rotate_refresh(refresh_plain: str) -> IssuedSession:
    """Canjea un refresh token por uno nuevo de la misma familia y un access token.

    Atomicidad: la transacción toma el candado de la familia (`_lock_family`) y luego relee la
    fila con `SELECT ... FOR UPDATE`; en esa misma transacción la marca como rotada e inserta el
    hijo. Dos peticiones simultáneas con el mismo token se serializan; la segunda relee la fila
    ya rotada y no emite nada. Una revocación concurrente de la familia (logout o reuso) también
    espera el candado, así que no puede dejar vivo al hijo.

    Reuso de un token ya rotado: dentro de `refresh_reuse_grace_seconds` (dos pestañas que
    refrescan a la vez) solo se rechaza; fuera de la ventana se revoca toda la familia.
    """
    token_hash = hash_refresh_token(refresh_plain)
    async with tenant_session() as session:
        owner = (
            await session.execute(
                select(RefreshToken.user_id, RefreshToken.tenant_id, RefreshToken.family_id).where(
                    RefreshToken.token_hash == token_hash
                )
            )
        ).one_or_none()
    if owner is None:
        logger.info("auth.refresh_rejected reason=unknown_token")
        raise InvalidRefresh
    user_id, tenant_id, family_id = owner

    grace = timedelta(seconds=get_settings().refresh_reuse_grace_seconds)
    rejection: str | None = None
    rotated: tuple[Role, str] | None = None
    # El contexto de usuario y comercio permite leer la membresía en la misma transacción.
    async with tenant_session(user_id=user_id, tenant_id=tenant_id) as session:
        # Primero el candado de familia; la lectura siguiente ve todo lo confirmado antes.
        await _lock_family(session, family_id)
        token = await session.scalar(
            select(RefreshToken).where(RefreshToken.token_hash == token_hash).with_for_update()
        )
        now = utcnow()
        if token is None:
            rejection = "unknown_token"
        elif token.revoked_at is not None:
            rejection = "revoked"
        elif token.rotated_at is not None:
            if now - token.rotated_at > grace:
                await _revoke_family(session, token.family_id, now)
                rejection = "reuse_detected_family_revoked"
            else:
                rejection = "reuse_within_grace"
        elif token.expires_at <= now:
            rejection = "expired"
        else:
            try:
                role = await active_role(session, user_id, tenant_id)
            except AuthError:
                # Membresía, comercio o usuario ya no activos: la sesión no revive aunque se
                # reactiven después.
                await _revoke_family(session, token.family_id, now)
                rejection = "access_revoked_family_revoked"
            else:
                token.rotated_at = now
                child_plain, child = _new_refresh_row(
                    user_id=user_id,
                    tenant_id=tenant_id,
                    family_id=token.family_id,
                    now=now,
                    user_agent=token.user_agent,
                )
                session.add(child)
                rotated = (role, child_plain)

    if rotated is None:
        family = token.family_id if token is not None else None
        logger.warning("auth.refresh_rejected reason=%s family_id=%s", rejection, family)
        raise InvalidRefresh
    role, plain = rotated
    logger.info("auth.session_refreshed user_id=%s tenant_id=%s", user_id, tenant_id)
    return _issue(user_id=user_id, tenant_id=tenant_id, role=role, refresh_plain=plain)


async def revoke_refresh(refresh_plain: str) -> None:
    """Cierra la sesión: revoca toda la familia del token. Un token desconocido no hace nada."""
    token_hash = hash_refresh_token(refresh_plain)
    async with tenant_session() as session:
        family_id = await session.scalar(
            select(RefreshToken.family_id).where(RefreshToken.token_hash == token_hash)
        )
        if family_id is not None:
            await _revoke_family(session, family_id, utcnow())
    logger.info("auth.logout family_id=%s", family_id)


# --- Usuarios del comercio --------------------------------------------------------------------
#
# Estas funciones reciben la sesión de la petición (`get_tenant_db`, con el comercio fijado) y
# no confirman: la transacción la cierra la dependencia, con la auditoría incluida.

_USERS_EMAIL_UNIQUE = "uq_users_lower_email"


class UserManagementError(Exception):
    """Base de los errores de gestión de usuarios (el router los traduce a respuestas HTTP)."""


class EmailTaken(UserManagementError):
    pass


class MembershipNotFound(UserManagementError):
    """No existe o es de otro comercio: no se distingue."""


class LastOwner(UserManagementError):
    pass


class OwnerChangeForbidden(UserManagementError):
    pass


@dataclass(frozen=True)
class TenantMember:
    membership_id: UUID
    user_id: UUID
    email: str
    role: Role
    status: str


async def _fetch_members(
    session: AsyncSession, tenant_id: UUID, membership_id: UUID | None = None
) -> list[TenantMember]:
    # Filtro explícito por comercio: la política de RLS de `memberships` también deja ver las
    # membresías propias del usuario en otros comercios.
    query = (
        select(Membership.id, Membership.user_id, User.email, Membership.role, Membership.status)
        .join(User, User.id == Membership.user_id)
        .where(Membership.tenant_id == tenant_id)
    )
    if membership_id is not None:
        query = query.where(Membership.id == membership_id)
    rows = await session.execute(query.order_by(User.email, Membership.id))
    return [
        TenantMember(membership_id, user_id, email, Role(role), status)
        for membership_id, user_id, email, role, status in rows
    ]


async def list_tenant_members(session: AsyncSession, tenant_id: UUID) -> list[TenantMember]:
    """Membresías del comercio (de cualquier estado), ordenadas por email."""
    return await _fetch_members(session, tenant_id)


async def get_profile(session: AsyncSession, *, user_id: UUID, tenant_id: UUID) -> tuple[str, str]:
    """Email del usuario y nombre del comercio de la membresía (para `GET /me`).

    `NotAMember` si la membresía ya no existe (por ejemplo, se borró después de validar el
    principal).
    """
    row = (
        await session.execute(
            select(User.email, Tenant.name)
            .select_from(Membership)
            .join(User, User.id == Membership.user_id)
            .join(Tenant, Tenant.id == Membership.tenant_id)
            .where(Membership.user_id == user_id, Membership.tenant_id == tenant_id)
        )
    ).one_or_none()
    if row is None:
        raise NotAMember
    return row[0], row[1]


def _violates(exc: IntegrityError, constraint: str) -> bool:
    orig = exc.orig
    return isinstance(orig, UniqueViolation) and orig.diag.constraint_name == constraint


async def create_tenant_user(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    actor_user_id: UUID,
    email: str,
    password: str,
    role: Role,
) -> TenantMember:
    """Crea el usuario y su membresía activa en el comercio, y lo audita (`user.created`).

    El email es único en toda la plataforma (sin distinguir mayúsculas): uno que ya existe, en
    este o en otro comercio, da `EmailTaken`.
    """
    normalized = normalize_email(email)
    taken = await session.scalar(select(User.id).where(func.lower(User.email) == normalized))
    if taken is not None:
        raise EmailTaken
    # Argon2 consume CPU: fuera del event loop.
    password_hash = await asyncio.to_thread(hash_password, password)
    user = User(email=normalized, password_hash=password_hash)
    session.add(user)
    try:
        await session.flush()
    except IntegrityError as exc:
        # Alta simultánea con el mismo email: decide el índice único. La transacción queda
        # abortada y la dependencia la descarta al propagarse el error.
        if _violates(exc, _USERS_EMAIL_UNIQUE):
            raise EmailTaken from None
        raise
    membership = Membership(tenant_id=tenant_id, user_id=user.id, role=role.value, status=_ACTIVE)
    session.add(membership)
    await session.flush()
    await write_audit(
        session,
        tenant_id=tenant_id,
        actor_user_id=actor_user_id,
        action="user.created",
        entity="membership",
        entity_id=str(membership.id),
        data={"user_id": str(user.id), "email": normalized, "role": role.value},
    )
    logger.info(
        "users.created membership_id=%s tenant_id=%s email=%s",
        membership.id,
        tenant_id,
        mask_email(normalized),
    )
    return TenantMember(membership.id, user.id, normalized, role, _ACTIVE)


async def update_membership(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    actor_user_id: UUID,
    actor_role: Role,
    membership_id: UUID,
    role: Role | None,
    status: str | None,
) -> TenantMember:
    """Cambia rol y/o estado de una membresía del comercio y lo audita (`user.updated`).

    Regla del último dueño, a prueba de concurrencia: antes de leer la membresía se bloquean con
    `SELECT ... FOR UPDATE` (en orden de id) todas las membresías de dueño activas del comercio.
    Dos cambios simultáneos en el mismo comercio se serializan ahí: el segundo espera a que el
    primero confirme y, al despertar, PostgreSQL reevalúa el filtro sobre las filas que el
    primero modificó, así que solo cuenta los dueños que siguen activos. Como todos toman ese
    candado primero y en el mismo orden, el candado de la fila destino no puede interbloquearse.
    """
    owner = Role.owner.value
    active_owner_ids = set(
        (
            await session.scalars(
                select(Membership.id)
                .where(
                    Membership.tenant_id == tenant_id,
                    Membership.role == owner,
                    Membership.status == _ACTIVE,
                )
                .order_by(Membership.id)
                .with_for_update()
            )
        ).all()
    )
    membership = await session.scalar(
        select(Membership)
        .where(Membership.id == membership_id, Membership.tenant_id == tenant_id)
        .with_for_update()
    )
    if membership is None:
        raise MembershipNotFound
    if membership.role == owner and actor_role is not Role.owner:
        raise OwnerChangeForbidden

    new_role = role.value if role is not None else membership.role
    new_status = status if status is not None else membership.status
    was_active_owner = membership.role == owner and membership.status == _ACTIVE
    stays_active_owner = new_role == owner and new_status == _ACTIVE
    if was_active_owner and not stays_active_owner and not active_owner_ids - {membership.id}:
        raise LastOwner

    changes: dict[str, dict[str, str]] = {}
    if new_role != membership.role:
        changes["role"] = {"old": membership.role, "new": new_role}
    if new_status != membership.status:
        changes["status"] = {"old": membership.status, "new": new_status}
    if changes:
        membership.role = new_role
        membership.status = new_status
        await session.flush()
        await write_audit(
            session,
            tenant_id=tenant_id,
            actor_user_id=actor_user_id,
            action="user.updated",
            entity="membership",
            entity_id=str(membership.id),
            data=dict(changes),
        )
        logger.info(
            "users.updated membership_id=%s tenant_id=%s fields=%s",
            membership.id,
            tenant_id,
            ",".join(sorted(changes)),
        )
    (member,) = await _fetch_members(session, tenant_id, membership.id)
    return member
