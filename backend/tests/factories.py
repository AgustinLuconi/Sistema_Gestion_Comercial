"""Fábricas de datos y cliente HTTP compartidos por los tests de los módulos.

Las fábricas escriben con la sesión que reciben (normalmente `admin_db`, que tiene BYPASSRLS)
y solo hacen `flush`: quien las llama confirma con `commit()` cuando termina de armar el caso.
"""

import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import Role
from app.core.security import create_access_token, hash_password
from app.main import create_app
from app.modules.identity.models import Membership, Tenant, User

# Contraseña de todos los usuarios creados con `add_member` (sirve para probar el login real).
PASSWORD = "clave-correcta-123"
_PASSWORD_HASH = hash_password(PASSWORD)


@dataclass(frozen=True)
class Member:
    user_id: uuid.UUID
    tenant_id: uuid.UUID
    membership_id: uuid.UUID
    email: str
    role: Role


async def add_tenant(db: AsyncSession, slug: str, name: str) -> uuid.UUID:
    tenant = Tenant(name=name, slug=slug)
    db.add(tenant)
    await db.flush()
    return tenant.id


async def add_member(db: AsyncSession, tenant_id: uuid.UUID, email: str, role: Role) -> Member:
    """Usuario nuevo con contraseña `PASSWORD` y membresía activa en el comercio."""
    user = User(email=email, password_hash=_PASSWORD_HASH)
    db.add(user)
    await db.flush()
    membership = Membership(tenant_id=tenant_id, user_id=user.id, role=role.value, status="active")
    db.add(membership)
    await db.flush()
    return Member(user.id, tenant_id, membership.id, email, role)


def bearer(member: Member) -> dict[str, str]:
    """Encabezado `Authorization` con un access token válido, como el que emite el login."""
    token = create_access_token(
        user_id=member.user_id, tenant_id=member.tenant_id, role=member.role
    )
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def api_client() -> AsyncIterator[httpx.AsyncClient]:
    """Cliente HTTP en proceso sobre la aplicación real (`create_app()`)."""
    transport = httpx.ASGITransport(app=create_app())
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
