"""RLS de `categories` y `products`: otro comercio no lee, no actualiza, no borra ni inserta."""

import uuid
from dataclasses import dataclass
from decimal import Decimal

import pytest
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import tenant_session
from app.modules.catalog.models import Category, Product
from app.modules.parties.models import Supplier
from tests.factories import add_tenant


@dataclass
class Seed:
    a: uuid.UUID
    b: uuid.UUID
    category_a: uuid.UUID
    supplier_a: uuid.UUID
    category_b: uuid.UUID


def _product(tenant_id: uuid.UUID, category_id: uuid.UUID, **over: object) -> Product:
    values: dict[str, object] = {
        "tenant_id": tenant_id,
        "name": "Producto",
        "sku": f"SKU-{uuid.uuid4().hex[:8]}",
        "category_id": category_id,
        "cost": Decimal("1"),
        "sale_price": Decimal("1"),
        **over,
    }
    return Product(**values)


@pytest.fixture
async def seed(admin_db: AsyncSession) -> Seed:
    a = await add_tenant(admin_db, "comercio-a", "Comercio A")
    b = await add_tenant(admin_db, "comercio-b", "Comercio B")
    cat_a = Category(tenant_id=a, name="Categoría A")
    cat_b = Category(tenant_id=b, name="Categoría B")
    sup_a = Supplier(tenant_id=a, name="Proveedor A")
    admin_db.add_all([cat_a, cat_b, sup_a])
    await admin_db.flush()
    admin_db.add(_product(a, cat_a.id, supplier_id=sup_a.id))
    await admin_db.commit()
    return Seed(a, b, cat_a.id, sup_a.id, cat_b.id)


@pytest.mark.parametrize("model", [Category, Product])
async def test_other_tenant_cannot_read_update_or_delete(
    seed: Seed, model: type[Category | Product]
) -> None:
    async with tenant_session(tenant_id=seed.b) as session:
        assert await session.scalar(select(func.count()).select_from(model)) == (
            1 if model is Category else 0  # la categoría propia de B
        )
        updated = await session.execute(
            update(model).where(model.tenant_id == seed.a).values(name="hackeado")
        )
        assert updated.rowcount == 0  # type: ignore[attr-defined]
        deleted = await session.execute(delete(model).where(model.tenant_id == seed.a))
        assert deleted.rowcount == 0  # type: ignore[attr-defined]

    async with tenant_session() as session:  # sin contexto
        assert await session.scalar(select(func.count()).select_from(model)) == 0

    async with tenant_session(tenant_id=seed.a) as session:
        names = list((await session.scalars(select(model.name))).all())
    assert len(names) == 1 and "hackeado" not in names


async def test_cannot_insert_category_into_other_tenant(seed: Seed) -> None:
    with pytest.raises(DBAPIError):
        async with tenant_session(tenant_id=seed.b) as session:
            session.add(Category(tenant_id=seed.a, name="intrusa"))
            await session.flush()


async def test_cannot_insert_product_into_other_tenant(seed: Seed) -> None:
    with pytest.raises(DBAPIError):
        async with tenant_session(tenant_id=seed.b) as session:
            session.add(_product(seed.a, seed.category_a))
            await session.flush()


@pytest.mark.parametrize("reference", ["category", "supplier"])
async def test_product_cannot_reference_other_tenant_rows(seed: Seed, reference: str) -> None:
    """La FK compuesta (`tenant_id`, `*_id`) impide apuntar a filas de otro comercio aunque
    se conozca su id (las FK no pasan por RLS)."""
    over: dict[str, object] = (
        {"category_id": seed.category_a}
        if reference == "category"
        else {"category_id": seed.category_b, "supplier_id": seed.supplier_a}
    )
    with pytest.raises(DBAPIError):
        async with tenant_session(tenant_id=seed.b) as session:
            session.add(_product(seed.b, **over))  # type: ignore[arg-type]
            await session.flush()
