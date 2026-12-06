"""RLS de `stock_movements`: otro comercio no lee, no inserta ni apunta a productos ajenos.

UPDATE y DELETE no se prueban aquí: `sc_app` no tiene esos privilegios sobre la tabla (ver
`test_stock_invariants`), así que fallarían antes de llegar a RLS.
"""

import uuid
from dataclasses import dataclass
from decimal import Decimal

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import tenant_session
from app.core.permissions import Role
from app.modules.catalog.models import Category, Product
from app.modules.inventory.models import StockMovement
from tests.factories import add_member, add_tenant


@dataclass
class Seed:
    a: uuid.UUID
    b: uuid.UUID
    user_a: uuid.UUID
    user_b: uuid.UUID
    product_a: uuid.UUID
    product_b: uuid.UUID


def _movement(tenant_id: uuid.UUID, product_id: uuid.UUID, user_id: uuid.UUID) -> StockMovement:
    return StockMovement(
        tenant_id=tenant_id,
        product_id=product_id,
        kind="initial",
        quantity=Decimal(5),
        balance_after=Decimal(5),
        created_by=user_id,
    )


@pytest.fixture
async def seed(admin_db: AsyncSession) -> Seed:
    a = await add_tenant(admin_db, "comercio-a", "Comercio A")
    b = await add_tenant(admin_db, "comercio-b", "Comercio B")
    user_a = (await add_member(admin_db, a, "owner@a.com", Role.owner)).user_id
    user_b = (await add_member(admin_db, b, "owner@b.com", Role.owner)).user_id
    products = []
    for tenant in (a, b):
        category = Category(tenant_id=tenant, name="Categoría")
        admin_db.add(category)
        await admin_db.flush()
        product = Product(
            tenant_id=tenant,
            name="Producto",
            sku="SKU-1",
            category_id=category.id,
            cost=Decimal(1),
            sale_price=Decimal(1),
            stock_quantity=Decimal(5),
        )
        admin_db.add(product)
        await admin_db.flush()
        products.append(product.id)
    admin_db.add(_movement(a, products[0], user_a))
    await admin_db.commit()
    return Seed(a, b, user_a, user_b, products[0], products[1])


async def test_other_tenant_cannot_read_movements(seed: Seed) -> None:
    async with tenant_session(tenant_id=seed.b) as session:
        assert await session.scalar(select(func.count()).select_from(StockMovement)) == 0
    async with tenant_session() as session:  # sin contexto
        assert await session.scalar(select(func.count()).select_from(StockMovement)) == 0
    async with tenant_session(tenant_id=seed.a) as session:
        assert await session.scalar(select(func.count()).select_from(StockMovement)) == 1


async def test_cannot_insert_movement_into_other_tenant(seed: Seed) -> None:
    with pytest.raises(DBAPIError):
        async with tenant_session(tenant_id=seed.b) as session:
            session.add(_movement(seed.a, seed.product_a, seed.user_b))
            await session.flush()


async def test_movement_cannot_reference_other_tenant_product(seed: Seed) -> None:
    """FK compuesta (`tenant_id`, `product_id`): las FK no pasan por RLS, así que sin ella el
    comercio B podría colgar movimientos propios de un producto de A conociendo su id."""
    with pytest.raises(DBAPIError):
        async with tenant_session(tenant_id=seed.b) as session:
            session.add(_movement(seed.b, seed.product_a, seed.user_b))
            await session.flush()
    # con su propio producto sí puede
    async with tenant_session(tenant_id=seed.b) as session:
        session.add(_movement(seed.b, seed.product_b, seed.user_b))
        await session.flush()
