"""CLI del operador de la plataforma: alta, suspensión y reactivación de comercios.

Uso: `python -m app.cli <subcomando>` (desde `backend/`).

Corre con el rol `sc_admin` (BYPASSRLS), por eso toda validación de entrada ocurre antes de
abrir la base y cada comando usa una única transacción: si algo falla no se guarda nada.
La contraseña del dueño nunca viaja por argumentos: se pide con `getpass` o por
`--password-stdin`, y jamás se imprime ni se registra.

`main` es síncrona (punto de entrada de consola) y usa `asyncio.run`, que no puede llamarse
dentro de un event loop en marcha: los tests async la invocan con `asyncio.to_thread(main, argv)`.
"""

import argparse
import asyncio
import getpass
import logging
import re
import sys
from typing import Never

from pydantic import EmailStr, TypeAdapter, ValidationError
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import write_audit
from app.core.db import admin_session
from app.core.permissions import Role
from app.core.security import hash_password
from app.modules.identity.models import Membership, Tenant, User
from app.modules.identity.service import mask_email, normalize_email

logger = logging.getLogger(__name__)

# Misma regla que el CHECK `slug_format` de la tabla `tenants`.
SLUG_PATTERN = re.compile(r"^[a-z0-9-]{3,40}$")
# Misma política que la API (`CreateUserRequest`).
PASSWORD_MIN = 10
PASSWORD_MAX = 128
_ACTIVE = "active"
_SUSPENDED = "suspended"
_EMAIL = TypeAdapter(EmailStr)


class CliError(Exception):
    """Error de uso o de datos: se muestra en stderr y el código de salida es 2."""


def _fail(message: str) -> Never:
    raise CliError(message)


def _validate_name(raw: str) -> str:
    name = raw.strip()
    if not name:
        _fail("El nombre del comercio no puede estar vacío.")
    return name


def _validate_slug(slug: str) -> str:
    if not SLUG_PATTERN.fullmatch(slug):
        _fail(
            f"Slug inválido: '{slug}'. Use entre 3 y 40 caracteres: letras minúsculas, "
            "números y guiones."
        )
    return slug


def _validate_email(raw: str) -> str:
    normalized = normalize_email(raw)
    try:
        _EMAIL.validate_python(normalized)
    except ValidationError:
        _fail("El email del dueño no es válido.")
    return normalized


def _check_password(password: str) -> str:
    if not PASSWORD_MIN <= len(password) <= PASSWORD_MAX:
        _fail(f"La contraseña debe tener entre {PASSWORD_MIN} y {PASSWORD_MAX} caracteres.")
    return password


def _read_password(*, from_stdin: bool) -> str:
    if from_stdin:
        return _check_password(sys.stdin.readline().rstrip("\r\n"))
    password = getpass.getpass("Contraseña del dueño: ")
    if password != getpass.getpass("Repita la contraseña: "):
        _fail("Las contraseñas no coinciden.")
    return _check_password(password)


async def _tenant_by_slug(session: AsyncSession, slug: str) -> Tenant:
    tenant = await session.scalar(select(Tenant).where(Tenant.slug == slug).with_for_update())
    if tenant is None:
        _fail(f"No existe un comercio con el slug '{slug}'.")
    return tenant


async def create_tenant(*, name: str, slug: str, owner_email: str, password_stdin: bool) -> None:
    name = _validate_name(name)
    slug = _validate_slug(slug)
    email = _validate_email(owner_email)
    try:
        async with admin_session() as session:
            if await session.scalar(select(Tenant.id).where(Tenant.slug == slug)) is not None:
                _fail(f"Ya existe un comercio con el slug '{slug}'.")
            user = await session.scalar(select(User).where(func.lower(User.email) == email))
            reused = user is not None
            if user is None:
                # Solo se pide contraseña para un usuario nuevo; la de uno existente no se toca.
                password = _read_password(from_stdin=password_stdin)
                # Hash síncrono: el CLI no atiende peticiones concurrentes.
                user = User(email=email, password_hash=hash_password(password))
                session.add(user)
            tenant = Tenant(name=name, slug=slug)
            session.add(tenant)
            await session.flush()
            session.add(
                Membership(
                    tenant_id=tenant.id, user_id=user.id, role=Role.owner.value, status=_ACTIVE
                )
            )
            await write_audit(
                session,
                tenant_id=tenant.id,
                actor_user_id=None,
                action="tenant.created",
                entity="tenant",
                entity_id=str(tenant.id),
                data={"slug": slug, "owner_user_id": str(user.id), "owner_reused": reused},
            )
            tenant_id = tenant.id
    except IntegrityError:
        # Alta simultánea del mismo slug o email: la restricción única decide; no queda nada.
        _fail("No se pudo crear el comercio: el slug o el email ya están en uso.")
    logger.info(
        "cli.tenant_created tenant_id=%s slug=%s owner=%s reused=%s",
        tenant_id,
        slug,
        mask_email(email),
        reused,
    )
    suffix = " (se reutilizó el usuario existente)" if reused else ""
    print(f"Comercio '{slug}' creado ({tenant_id}); dueño: {mask_email(email)}{suffix}.")


async def _set_status(slug: str, *, target: str, action: str, verb: str, state: str) -> None:
    slug = _validate_slug(slug)
    async with admin_session() as session:
        tenant = await _tenant_by_slug(session, slug)
        if tenant.status == target:
            print(f"El comercio '{slug}' ya estaba {state}; no se hizo ningún cambio.")
            return
        previous = tenant.status
        tenant.status = target
        await write_audit(
            session,
            tenant_id=tenant.id,
            actor_user_id=None,
            action=action,
            entity="tenant",
            entity_id=str(tenant.id),
            data={"slug": slug, "from": previous, "to": target},
        )
        tenant_id = tenant.id
    logger.info("cli.%s tenant_id=%s slug=%s", action, tenant_id, slug)
    print(f"Comercio '{slug}' {verb}.")


async def suspend_tenant(*, slug: str) -> None:
    await _set_status(
        slug, target=_SUSPENDED, action="tenant.suspended", verb="suspendido", state="suspendido"
    )


async def reactivate_tenant(*, slug: str) -> None:
    await _set_status(
        slug, target=_ACTIVE, action="tenant.reactivated", verb="reactivado", state="activo"
    )


async def list_tenants() -> None:
    async with admin_session() as session:
        rows = (
            await session.execute(
                select(Tenant.slug, Tenant.name, Tenant.status).order_by(Tenant.slug)
            )
        ).all()
    for slug, name, status in rows:
        print(f"{slug}\t{name}\t{status}")


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m app.cli", description="Operación de la plataforma (comercios)."
    )
    sub = parser.add_subparsers(dest="command", required=True, metavar="comando")

    create = sub.add_parser("create-tenant", help="crea un comercio y su dueño")
    create.add_argument("--name", required=True, help="nombre del comercio")
    create.add_argument("--slug", required=True, help="identificador: a-z, 0-9 y guiones (3-40)")
    create.add_argument("--owner-email", required=True, help="email del dueño")
    create.add_argument(
        "--password-stdin",
        action="store_true",
        help="lee la contraseña del dueño de la entrada estándar (nunca por argumento)",
    )
    for name, help_text in (
        ("suspend-tenant", "suspende un comercio"),
        ("reactivate-tenant", "reactiva un comercio suspendido"),
    ):
        command = sub.add_parser(name, help=help_text)
        command.add_argument("--slug", required=True)
    sub.add_parser("list-tenants", help="lista los comercios")
    return parser


async def _dispatch(args: argparse.Namespace) -> None:
    match args.command:
        case "create-tenant":
            await create_tenant(
                name=args.name,
                slug=args.slug,
                owner_email=args.owner_email,
                password_stdin=args.password_stdin,
            )
        case "suspend-tenant":
            await suspend_tenant(slug=args.slug)
        case "reactivate-tenant":
            await reactivate_tenant(slug=args.slug)
        case "list-tenants":
            await list_tenants()


def main(argv: list[str] | None = None) -> int:
    """Devuelve 0 si todo salió bien y 2 ante un error de uso o de datos."""
    try:
        args = _build_parser().parse_args(argv)
    except SystemExit as exc:  # argparse ya imprimió el mensaje de uso
        return exc.code if isinstance(exc.code, int) else 2
    try:
        asyncio.run(_dispatch(args))
    except CliError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
