"""Fixtures y ayudas de los tests de catálogo (categorías y productos)."""

from decimal import Decimal
from typing import Any

import httpx

from app.modules.catalog.pricing import compute_sale_price
from tests.factories import Member, bearer
from tests.parties.conftest import World, world  # noqa: F401  (fixture compartida)

CATEGORIES = "/api/v1/categories"
PRODUCTS = "/api/v1/products"
SUPPLIERS = "/api/v1/suppliers"

PRICE_FIELDS = ("cost", "markup_pct", "iva_pct", "ganancias_pct", "iibb_pct", "otros_pct")

FULL_KEYS = {
    "id",
    "name",
    "sku",
    "description",
    "category_id",
    "supplier_id",
    "cost",
    "markup_pct",
    "iva_pct",
    "ganancias_pct",
    "iibb_pct",
    "otros_pct",
    "sale_price",
    "min_stock",
    "max_stock",
    "stock_quantity",
    "status",
    "created_at",
    "updated_at",
}
RESTRICTED_KEYS = {
    "id",
    "name",
    "sku",
    "category_id",
    "description",
    "sale_price",
    "stock_quantity",
    "status",
}

__all__ = ["World", "world"]


async def new_category(client: httpx.AsyncClient, member: Member, name: str = "Bebidas") -> str:
    r = await client.post(CATEGORIES, json={"name": name}, headers=bearer(member))
    assert r.status_code == 201, r.text
    return str(r.json()["id"])


async def new_supplier(client: httpx.AsyncClient, member: Member, name: str = "Prov") -> str:
    r = await client.post(SUPPLIERS, json={"name": name}, headers=bearer(member))
    assert r.status_code == 201, r.text
    return str(r.json()["id"])


def product_body(category: str, **over: Any) -> dict[str, Any]:
    return {
        "name": "Gaseosa 2L",
        "sku": "GAS-2L",
        "category_id": category,
        "cost": "100",
        "markup_pct": "35",
        "iva_pct": "21",
        "ganancias_pct": "0",
        "iibb_pct": "3.5",
        "otros_pct": "0",
        **over,
    }


async def create_product(
    client: httpx.AsyncClient, member: Member, category: str, **over: Any
) -> httpx.Response:
    return await client.post(PRODUCTS, json=product_body(category, **over), headers=bearer(member))


async def new_product(
    client: httpx.AsyncClient, member: Member, category: str, **over: Any
) -> dict[str, Any]:
    r = await create_product(client, member, category, **over)
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


def expected_price(body: dict[str, Any]) -> str:
    """Precio esperado (texto) según los campos de una respuesta `ProductFull`."""
    return str(compute_sale_price(*(Decimal(body[f]) for f in PRICE_FIELDS)))
