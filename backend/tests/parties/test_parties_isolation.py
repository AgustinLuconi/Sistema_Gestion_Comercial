"""RLS de `suppliers` y `customers`: otro comercio no lee, no actualiza y no borra."""

import uuid

import pytest
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import tenant_session
from app.modules.parties.models import Customer, Supplier
from tests.factories import add_tenant


@pytest.fixture
async def tenants(admin_db: AsyncSession) -> tuple[uuid.UUID, uuid.UUID]:
    a = await add_tenant(admin_db, "comercio-a", "Comercio A")
    b = await add_tenant(admin_db, "comercio-b", "Comercio B")
    admin_db.add_all(
        [
            Supplier(tenant_id=a, name="Proveedor A"),
            Customer(tenant_id=a, name="Cliente A"),
        ]
    )
    await admin_db.commit()
    return a, b


@pytest.mark.parametrize("model", [Supplier, Customer])
async def test_other_tenant_cannot_read_update_or_delete(
    tenants: tuple[uuid.UUID, uuid.UUID], admin_db: AsyncSession, model: type[Supplier | Customer]
) -> None:
    a, b = tenants
    async with tenant_session(tenant_id=b) as session:
        assert await session.scalar(select(func.count()).select_from(model)) == 0
        updated = await session.execute(update(model).values(name="hackeado"))
        assert updated.rowcount == 0  # type: ignore[attr-defined]
        deleted = await session.execute(delete(model))
        assert deleted.rowcount == 0  # type: ignore[attr-defined]

    async with tenant_session() as session:  # sin contexto
        assert await session.scalar(select(func.count()).select_from(model)) == 0

    async with tenant_session(tenant_id=a) as session:
        names = list((await session.scalars(select(model.name))).all())
    assert len(names) == 1 and "hackeado" not in names


@pytest.mark.parametrize("model", [Supplier, Customer])
async def test_cannot_insert_into_other_tenant(
    tenants: tuple[uuid.UUID, uuid.UUID], model: type[Supplier | Customer]
) -> None:
    a, b = tenants
    with pytest.raises(DBAPIError):
        async with tenant_session(tenant_id=b) as session:
            session.add(model(tenant_id=a, name="intruso"))
            await session.flush()
