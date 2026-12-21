"""Ayudas de los tests de caja y ventas."""

from typing import Any

import httpx

from tests.factories import Member, bearer
from tests.inventory.conftest import stocked_product
from tests.parties.conftest import World, world  # noqa: F401  (fixture compartida)

__all__ = ["World", "world"]

CASH = "/api/v1/cash-sessions"
SALES = "/api/v1/sales"


async def open_cash(
    client: httpx.AsyncClient, member: Member, opening: str = "1000"
) -> dict[str, Any]:
    r = await client.post(CASH, json={"opening_amount": opening}, headers=bearer(member))
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


async def product(
    client: httpx.AsyncClient,
    admin: Member,
    *,
    sku: str,
    stock: str = "10",
    cost: str = "100",
    **over: Any,
) -> dict[str, Any]:
    """Producto con stock inicial. Con los impuestos por defecto de `product_body` (IVA 21,
    IIBB 3.5, markup 35) un costo de 100 da un precio de 168.0750."""
    return await stocked_product(
        client,
        admin,
        initial=stock,
        name=over.pop("name", f"Producto {sku}"),
        sku=sku,
        cost=cost,
        category_name=over.pop("category_name", f"Cat {sku}"),
        **over,
    )


async def sell(
    client: httpx.AsyncClient,
    member: Member,
    items: list[tuple[str, str]],
    payments: list[tuple[str, str]],
    **over: Any,
) -> httpx.Response:
    body: dict[str, Any] = {
        "items": [{"product_id": pid, "quantity": qty} for pid, qty in items],
        "payments": [{"method": m, "amount": a} for m, a in payments],
        **over,
    }
    return await client.post(SALES, json=body, headers=bearer(member))
