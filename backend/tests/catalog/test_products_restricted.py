"""Vista restringida del producto: quien solo tiene `catalog.read` (el cajero) no ve costo,
markup, porcentajes, stock mínimo/máximo ni proveedor, ni puede deducirlos ordenando o filtrando.
"""

import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

import httpx
import pytest

from app.main import create_app
from app.modules.catalog.models import Product
from app.modules.catalog.schemas import ProductFull, ProductRestricted, product_view
from tests.catalog.conftest import (
    CATEGORIES,
    FULL_KEYS,
    PRODUCTS,
    RESTRICTED_KEYS,
    SUPPLIERS,
    World,
    expected_price,
    new_category,
    new_product,
    new_supplier,
)
from tests.factories import bearer

SECRETS = {
    "cost": "7654.3219",
    "markup_pct": "87.6543",
    "iva_pct": "13.1313",
    "ganancias_pct": "2.7182",
    "iibb_pct": "3.1415",
    "otros_pct": "1.4142",
    "min_stock": "4321.987",
    "max_stock": "9876.543",
}
HIDDEN_FIELDS = FULL_KEYS - RESTRICTED_KEYS - {"created_at", "updated_at"}


async def _secret_product(client: httpx.AsyncClient, world: World) -> dict[str, Any]:
    cid = await new_category(client, world.admin, "Secreta")
    sid = await new_supplier(client, world.admin, "Proveedor Secreto")
    body = await new_product(
        client, world.admin, cid, name="Secreto", sku="SEC-1", supplier_id=sid, **SECRETS
    )
    assert body["sale_price"] == expected_price(body)
    # precondición: el precio de venta no contiene por casualidad ningún valor oculto
    for value in (*SECRETS.values(), "7654"):
        assert value not in body["sale_price"]
    return body


def _assert_no_secrets(responses: list[httpx.Response], product: dict[str, Any]) -> None:
    fragments = [*SECRETS.values(), "7654", "Proveedor Secreto", product["supplier_id"]]
    for r in responses:
        raw = r.text + str(r.headers)
        for fragment in fragments:
            assert fragment not in raw, (r.request.method, str(r.request.url), fragment)


async def test_cashier_list_and_detail_have_exactly_restricted_keys(
    api_client: httpx.AsyncClient, world: World
) -> None:
    product = await _secret_product(api_client, world)
    hc = bearer(world.cashier)

    listed = await api_client.get(PRODUCTS, headers=hc)
    assert listed.status_code == 200
    page = listed.json()
    assert set(page) == {"items", "total", "page", "page_size"}
    assert page["total"] == 1
    item = page["items"][0]
    assert set(item.keys()) == RESTRICTED_KEYS
    assert item == {k: product[k] for k in RESTRICTED_KEYS}

    detail = await api_client.get(f"{PRODUCTS}/{product['id']}", headers=hc)
    assert detail.status_code == 200
    assert set(detail.json().keys()) == RESTRICTED_KEYS
    assert detail.json() == item

    # con catalog.manage, la vista completa
    for member in (world.admin, world.owner):
        full = await api_client.get(f"{PRODUCTS}/{product['id']}", headers=bearer(member))
        assert set(full.json().keys()) == FULL_KEYS
        listed_full = await api_client.get(PRODUCTS, headers=bearer(member))
        assert set(listed_full.json()["items"][0].keys()) == FULL_KEYS


@pytest.mark.parametrize(
    "sort",
    [
        "cost",
        "-cost",
        "markup_pct",
        "-markup_pct",
        "iva_pct",
        "ganancias_pct",
        "iibb_pct",
        "otros_pct",
        "min_stock",
        "-max_stock",
        "supplier_id",
    ],
)
async def test_cashier_sort_by_hidden_field_is_400(
    api_client: httpx.AsyncClient, world: World, sort: str
) -> None:
    await _secret_product(api_client, world)
    r = await api_client.get(PRODUCTS, params={"sort": sort}, headers=bearer(world.cashier))
    assert r.status_code == 400
    assert r.json() == {"detail": "sort_not_allowed"}
    # también si el orden oculto se repite junto a uno permitido
    r = await api_client.get(f"{PRODUCTS}?sort=name&sort={sort}", headers=bearer(world.cashier))
    assert r.status_code == 400


@pytest.mark.parametrize("sort", ["name", "-name", "sku", "sale_price", "-stock_quantity"])
async def test_cashier_allowed_sorts(
    api_client: httpx.AsyncClient, world: World, sort: str
) -> None:
    await _secret_product(api_client, world)
    r = await api_client.get(PRODUCTS, params={"sort": sort}, headers=bearer(world.cashier))
    assert r.status_code == 200
    assert set(r.json()["items"][0]) == RESTRICTED_KEYS


async def test_manager_can_sort_by_cost_and_markup(
    api_client: httpx.AsyncClient, world: World
) -> None:
    await _secret_product(api_client, world)
    for sort in ("cost", "-cost", "markup_pct", "-markup_pct"):
        r = await api_client.get(PRODUCTS, params={"sort": sort}, headers=bearer(world.admin))
        assert r.status_code == 200, sort


@pytest.mark.parametrize(
    "query",
    [
        "supplier_id={sid}",
        "supplier_id=",
        "supplier_id=no-uuid",
        "stock_level=bajo",
        "stock_level=en_stock",
        "stock_level=sin_stock",
        "stock_level=",
        "stock_level=mucho",
        "cost=7654.3219",
        "markup_pct=87.6543",
        "min_stock=1",
        "name=x&supplier_id={sid}",
    ],
)
async def test_cashier_filter_by_hidden_field_is_400(
    api_client: httpx.AsyncClient, world: World, query: str
) -> None:
    product = await _secret_product(api_client, world)
    url = f"{PRODUCTS}?{query.format(sid=product['supplier_id'])}"
    r = await api_client.get(url, headers=bearer(world.cashier))
    assert r.status_code == 400, r.text
    assert r.json() == {"detail": "filter_not_allowed"}


async def test_cashier_search_does_not_match_hidden_values(
    api_client: httpx.AsyncClient, world: World
) -> None:
    product = await _secret_product(api_client, world)
    hc = bearer(world.cashier)
    for q in ("7654", "7654.3219", "87.6543", "4321", "Proveedor Secreto"):
        r = await api_client.get(PRODUCTS, params={"q": q}, headers=hc)
        assert r.status_code == 200
        assert r.json()["total"] == 0, q
    for q in ("secreto", "SEC-1"):
        r = await api_client.get(PRODUCTS, params={"q": q}, headers=hc)
        assert [i["id"] for i in r.json()["items"]] == [product["id"]]


async def test_no_cashier_response_contains_hidden_values(
    api_client: httpx.AsyncClient, world: World
) -> None:
    product = await _secret_product(api_client, world)
    pid, sid, cid = product["id"], product["supplier_id"], product["category_id"]
    hc = bearer(world.cashier)
    get = api_client.get
    responses = [
        await get(PRODUCTS, headers=hc),
        await get(PRODUCTS, params={"page_size": 200}, headers=hc),
        await get(PRODUCTS, params={"q": "7654"}, headers=hc),
        await get(PRODUCTS, params={"q": "Secreto"}, headers=hc),
        await get(PRODUCTS, params={"category_id": cid}, headers=hc),
        await get(PRODUCTS, params={"status": "active"}, headers=hc),
        await get(PRODUCTS, params={"sort": "-sale_price"}, headers=hc),
        await get(PRODUCTS, params={"sort": "cost"}, headers=hc),
        await get(PRODUCTS, params={"sort": "-markup_pct"}, headers=hc),
        await get(PRODUCTS, params={"supplier_id": sid}, headers=hc),
        await get(PRODUCTS, params={"stock_level": "bajo"}, headers=hc),
        await get(PRODUCTS, params={"cost": "7654.3219"}, headers=hc),
        await get(PRODUCTS, params={"page_size": 0}, headers=hc),
        await get(PRODUCTS, params={"sort": "nope"}, headers=hc),
        await get(f"{PRODUCTS}/{pid}", headers=hc),
        await get(f"{PRODUCTS}/00000000-0000-0000-0000-000000000001", headers=hc),
        await get(CATEGORIES, headers=hc),
        await get(f"{CATEGORIES}/{cid}", headers=hc),
        await get("/api/v1/customers", headers=hc),
        await get(SUPPLIERS, headers=hc),
        await get(f"{SUPPLIERS}/{sid}", headers=hc),
        await api_client.post(PRODUCTS, json={"name": "x"}, headers=hc),
        await api_client.patch(f"{PRODUCTS}/{pid}", json={"cost": "1"}, headers=hc),
        await api_client.delete(f"{PRODUCTS}/{pid}", headers=hc),
        await api_client.delete(f"{CATEGORIES}/{cid}", headers=hc),
        await api_client.delete(f"{SUPPLIERS}/{sid}", headers=hc),
    ]
    assert all(r.status_code < 500 for r in responses)
    _assert_no_secrets(responses, product)
    # el producto sigue intacto tras los intentos del cajero
    full = await get(f"{PRODUCTS}/{pid}", headers=bearer(world.admin))
    assert full.json() == product


def _full_product() -> Product:
    now = datetime.now(UTC)
    return Product(
        id=uuid.uuid4(),
        tenant_id=uuid.uuid4(),
        name="P",
        sku="S",
        description=None,
        category_id=uuid.uuid4(),
        supplier_id=uuid.uuid4(),
        cost=Decimal("1.0000"),
        markup_pct=Decimal("2.0000"),
        iva_pct=Decimal("3.0000"),
        ganancias_pct=Decimal("4.0000"),
        iibb_pct=Decimal("5.0000"),
        otros_pct=Decimal("6.0000"),
        sale_price=Decimal("7.0000"),
        min_stock=Decimal("8.000"),
        max_stock=Decimal("9.000"),
        stock_quantity=Decimal("0.000"),
        status="active",
        created_at=now,
        updated_at=now,
    )


def test_product_view_serializes_only_allowed_fields() -> None:
    product = _full_product()
    restricted = product_view(product, full=False)
    assert isinstance(restricted, ProductRestricted)
    assert set(restricted.model_dump(mode="json")) == RESTRICTED_KEYS
    assert set(ProductRestricted.model_fields) == RESTRICTED_KEYS
    full = product_view(product, full=True)
    assert isinstance(full, ProductFull)
    assert set(full.model_dump(mode="json")) == FULL_KEYS
    assert set(ProductFull.model_fields) == FULL_KEYS
    assert HIDDEN_FIELDS == set(SECRETS) | {"supplier_id"}


def test_openapi_declares_both_product_schemas() -> None:
    spec = create_app().openapi()
    schemas = spec["components"]["schemas"]
    assert set(schemas["ProductRestricted"]["properties"]) == RESTRICTED_KEYS
    assert set(schemas["ProductFull"]["properties"]) == FULL_KEYS
    detail = spec["paths"]["/api/v1/products/{product_id}"]["get"]["responses"]["200"]
    refs = str(detail["content"]["application/json"]["schema"])
    assert "#/components/schemas/ProductFull" in refs
    assert "#/components/schemas/ProductRestricted" in refs
    listing = spec["paths"]["/api/v1/products"]["get"]["responses"]["200"]
    refs = str(listing["content"]["application/json"]["schema"])
    assert "Page_ProductFull_" in refs and "Page_ProductRestricted_" in refs
