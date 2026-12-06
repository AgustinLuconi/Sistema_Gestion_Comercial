"""Ayudas de los tests de movimientos de stock."""

from decimal import Decimal
from typing import Any

import httpx
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.catalog.models import Product
from app.modules.inventory.models import StockMovement
from tests.catalog.conftest import PRODUCTS, new_category, new_product
from tests.factories import Member, bearer
from tests.parties.conftest import World, world  # noqa: F401  (fixture compartida)

__all__ = ["World", "world"]


def movements_url(product_id: str) -> str:
    return f"{PRODUCTS}/{product_id}/stock-movements"


async def stocked_product(
    client: httpx.AsyncClient, member: Member, initial: str = "0", **over: Any
) -> dict[str, Any]:
    """Producto nuevo (con su categoría) y, si `initial` > 0, su movimiento inicial."""
    category = await new_category(client, member, over.pop("category_name", "Almacén"))
    return await new_product(client, member, category, initial_stock=initial, **over)


async def move(
    client: httpx.AsyncClient,
    member: Member,
    product_id: str,
    kind: str,
    quantity: str,
    reason: str | None = "Recuento",
) -> httpx.Response:
    body: dict[str, Any] = {"kind": kind, "quantity": quantity}
    if reason is not None:
        body["reason"] = reason
    return await client.post(movements_url(product_id), json=body, headers=bearer(member))


async def ledger(db: AsyncSession, product_id: str) -> tuple[Decimal, Decimal, int]:
    """(saldo guardado, suma de movimientos, cantidad de movimientos), leídos con sc_admin."""
    db.expire_all()
    stock = await db.scalar(select(Product.stock_quantity).where(Product.id == product_id))
    total, count = (
        await db.execute(
            select(func.coalesce(func.sum(StockMovement.quantity), 0), func.count()).where(
                StockMovement.product_id == product_id
            )
        )
    ).one()
    await db.commit()  # no dejar una transacción abierta que retenga bloqueos
    assert stock is not None
    return stock, Decimal(total), int(count)
