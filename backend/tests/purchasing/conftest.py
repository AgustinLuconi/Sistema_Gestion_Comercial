"""Ayudas de los tests de compras."""

from typing import Any

import httpx

from tests.catalog.conftest import new_supplier
from tests.factories import Member, bearer
from tests.parties.conftest import World, world  # noqa: F401  (fixture compartida)
from tests.sales.conftest import product

__all__ = ["World", "new_supplier", "product", "world"]

ORDERS = "/api/v1/purchase-orders"


async def create_order(
    client: httpx.AsyncClient,
    member: Member,
    supplier_id: str,
    items: list[tuple[str, str, str]],
    **over: Any,
) -> httpx.Response:
    """`items`: (producto, cantidad, costo unitario)."""
    body: dict[str, Any] = {
        "supplier_id": supplier_id,
        "items": [{"product_id": p, "quantity": q, "unit_cost": c} for p, q, c in items],
        **over,
    }
    return await client.post(ORDERS, json=body, headers=bearer(member))


async def sent_order(
    client: httpx.AsyncClient,
    member: Member,
    supplier_id: str,
    items: list[tuple[str, str, str]],
    **over: Any,
) -> dict[str, Any]:
    r = await create_order(client, member, supplier_id, items, **over)
    assert r.status_code == 201, r.text
    r = await client.post(f"{ORDERS}/{r.json()['id']}/send", headers=bearer(member))
    assert r.status_code == 200, r.text
    body: dict[str, Any] = r.json()
    return body


async def receive(
    client: httpx.AsyncClient,
    member: Member,
    order_id: str,
    lines: list[tuple[str, str]] | list[tuple[str, str, bool]],
    **over: Any,
) -> httpx.Response:
    """`lines`: (ítem, cantidad[, actualizar costo])."""
    body: dict[str, Any] = {
        "lines": [
            {"item_id": line[0], "quantity": line[1], "update_cost": bool(line[2:] and line[2])}
            for line in lines
        ],
        **over,
    }
    return await client.post(f"{ORDERS}/{order_id}/receipts", json=body, headers=bearer(member))
