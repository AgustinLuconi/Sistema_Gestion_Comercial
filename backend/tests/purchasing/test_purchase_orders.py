"""Órdenes de compra: borrador, envío, recepción (stock y costo), cancelación, permisos y
aislamiento."""

from decimal import Decimal

import httpx
import pytest
from psycopg.errors import InsufficientPrivilege
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditLog
from app.core.db import tenant_session
from app.modules.inventory.models import StockMovement
from tests.catalog.conftest import PRODUCTS
from tests.factories import bearer
from tests.inventory.conftest import ledger
from tests.purchasing.conftest import (
    ORDERS,
    World,
    create_order,
    new_supplier,
    product,
    receive,
    sent_order,
)


async def _product(api_client: httpx.AsyncClient, world: World, product_id: str) -> dict[str, str]:
    r = await api_client.get(f"{PRODUCTS}/{product_id}", headers=bearer(world.admin))
    assert r.status_code == 200, r.text
    body: dict[str, str] = r.json()
    return body


async def test_draft_totals_edit_and_send(api_client: httpx.AsyncClient, world: World) -> None:
    supplier = await new_supplier(api_client, world.admin, "Distribuidora Sur")
    a = await product(api_client, world.admin, sku="A", stock="0")
    b = await product(api_client, world.admin, sku="B", stock="0")

    r = await create_order(
        api_client,
        world.admin,
        supplier,
        [(a["id"], "10", "99.995"), (b["id"], "2.5", "40")],
        expected_date="2027-01-10",
        notes="  ",
    )
    assert r.status_code == 201, r.text
    order = r.json()
    assert order["number"] == 1 and order["status"] == "draft"
    assert order["supplier_name"] == "Distribuidora Sur"
    assert order["currency"] == "ARS" and order["exchange_rate"] == "1.0000"
    assert order["notes"] is None  # en blanco se guarda vacío
    assert [(i["product_sku"], i["line_total"], i["pending_quantity"]) for i in order["items"]] == [
        ("A", "999.95", "10.000"),
        ("B", "100.00", "2.500"),
    ]
    assert order["total"] == order["total_ars"] == "1099.95"

    # En borrador se reemplazan los ítems y se cambia la moneda.
    r = await api_client.patch(
        f"{ORDERS}/{order['id']}",
        json={
            "currency": "USD",
            "exchange_rate": "1000",
            "items": [{"product_id": b["id"], "quantity": "3", "unit_cost": "1.5"}],
        },
        headers=bearer(world.admin),
    )
    assert r.status_code == 200, r.text
    order = r.json()
    assert [i["product_sku"] for i in order["items"]] == ["B"]
    assert (order["total"], order["total_ars"]) == ("4.50", "4500.00")

    second = await create_order(api_client, world.admin, supplier, [(a["id"], "1", "1")])
    assert second.json()["number"] == 2

    r = await api_client.post(f"{ORDERS}/{order['id']}/send", headers=bearer(world.admin))
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "sent" and r.json()["sent_at"] is not None
    r = await api_client.patch(
        f"{ORDERS}/{order['id']}", json={"notes": "tarde"}, headers=bearer(world.admin)
    )
    assert (r.status_code, r.json()["detail"]) == (409, "purchase_order_not_draft")
    r = await api_client.post(f"{ORDERS}/{order['id']}/send", headers=bearer(world.admin))
    assert r.status_code == 409

    listing = (await api_client.get(ORDERS, headers=bearer(world.admin))).json()
    assert listing["total"] == 2
    assert [(o["number"], o["status"], o["total"]) for o in listing["items"]] == [
        (2, "draft", "1.00"),
        (1, "sent", "4.50"),
    ]
    sent_only = (
        await api_client.get(ORDERS, params={"status": "sent"}, headers=bearer(world.admin))
    ).json()
    assert [o["number"] for o in sent_only["items"]] == [1]


@pytest.mark.parametrize(
    ("over", "code"),
    [
        ({"currency": "USD"}, "exchange_rate_required"),
        ({"currency": "ARS", "exchange_rate": "2"}, "exchange_rate_not_allowed"),
    ],
)
async def test_exchange_rate_rules(
    api_client: httpx.AsyncClient, world: World, over: dict[str, str], code: str
) -> None:
    supplier = await new_supplier(api_client, world.admin)
    a = await product(api_client, world.admin, sku="A")
    r = await create_order(api_client, world.admin, supplier, [(a["id"], "1", "1")], **over)
    assert (r.status_code, r.json()["detail"]) == (422, code)


async def test_invalid_orders(api_client: httpx.AsyncClient, world: World) -> None:
    supplier = await new_supplier(api_client, world.admin)
    a = await product(api_client, world.admin, sku="A")
    foreign_supplier = await new_supplier(api_client, world.other_owner, "Ajeno")
    foreign_product = await product(api_client, world.other_owner, sku="Z")

    r = await create_order(
        api_client, world.admin, supplier, [(a["id"], "1", "1"), (a["id"], "2", "1")]
    )
    assert (r.status_code, r.json()["detail"]) == (422, "duplicate_product")
    r = await create_order(api_client, world.admin, foreign_supplier, [(a["id"], "1", "1")])
    assert (r.status_code, r.json()["detail"]) == (404, "supplier_not_found")
    r = await create_order(api_client, world.admin, supplier, [(foreign_product["id"], "1", "1")])
    assert (r.status_code, r.json()["detail"]) == (404, "product_not_found")
    r = await create_order(api_client, world.admin, supplier, [(a["id"], "0", "1")])
    assert r.status_code == 422
    r = await create_order(api_client, world.admin, supplier, [(a["id"], "1", "-1")])
    assert r.status_code == 422
    r = await create_order(api_client, world.admin, supplier, [])
    assert r.status_code == 422
    assert (await api_client.get(ORDERS, headers=bearer(world.admin))).json()["total"] == 0


async def test_partial_then_full_receipt_adds_stock(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    supplier = await new_supplier(api_client, world.admin)
    a = await product(api_client, world.admin, sku="A", stock="2")
    b = await product(api_client, world.admin, sku="B", stock="0")
    order = await sent_order(
        api_client, world.admin, supplier, [(a["id"], "10", "100"), (b["id"], "4", "50")]
    )
    item_a, item_b = (i["id"] for i in order["items"])

    r = await receive(api_client, world.admin, order["id"], [(item_a, "6")], notes="Remito 123")
    assert r.status_code == 201, r.text
    order = r.json()
    assert order["status"] == "partially_received"
    assert [i["received_quantity"] for i in order["items"]] == ["6.000", "0.000"]
    assert order["receipts"][0]["notes"] == "Remito 123"
    assert (await _product(api_client, world, a["id"]))["stock_quantity"] == "8.000"

    movement = await admin_db.scalar(
        select(StockMovement).where(
            StockMovement.product_id == a["id"], StockMovement.kind == "purchase_receipt"
        )
    )
    assert movement is not None
    assert movement.quantity == Decimal(6)
    assert (movement.reference_type, str(movement.reference_id)) == (
        "purchase_receipt",
        order["receipts"][0]["id"],
    )
    await admin_db.commit()

    # No se recibe más de lo pendiente.
    r = await receive(api_client, world.admin, order["id"], [(item_a, "4.001")])
    assert (r.status_code, r.json()["detail"]) == (422, "quantity_exceeds_pending")
    r = await receive(api_client, world.admin, order["id"], [(item_a, "1"), (item_a, "1")])
    assert (r.status_code, r.json()["detail"]) == (422, "duplicate_item")

    r = await receive(api_client, world.admin, order["id"], [(item_a, "4"), (item_b, "4")])
    assert r.status_code == 201, r.text
    order = r.json()
    assert order["status"] == "received"
    assert [i["pending_quantity"] for i in order["items"]] == ["0.000", "0.000"]
    assert len(order["receipts"]) == 2

    stock, total, count = await ledger(admin_db, a["id"])
    assert stock == total == Decimal(12) and count == 3  # inicial + dos recepciones
    stock, total, _ = await ledger(admin_db, b["id"])
    assert stock == total == Decimal(4)

    r = await receive(api_client, world.admin, order["id"], [(item_b, "1")])
    assert (r.status_code, r.json()["detail"]) == (409, "purchase_order_not_open")
    r = await api_client.post(
        f"{ORDERS}/{order['id']}/cancel", json={"reason": "x"}, headers=bearer(world.admin)
    )
    assert (r.status_code, r.json()["detail"]) == (409, "purchase_order_not_cancellable")

    log = await admin_db.scalar(
        select(AuditLog).where(AuditLog.action == "purchase_order.received").limit(1)
    )
    assert log is not None and log.data["number"] == 1


async def test_cannot_receive_draft_or_foreign_item(
    api_client: httpx.AsyncClient, world: World
) -> None:
    supplier = await new_supplier(api_client, world.admin)
    a = await product(api_client, world.admin, sku="A")
    draft = (await create_order(api_client, world.admin, supplier, [(a["id"], "1", "1")])).json()
    r = await receive(api_client, world.admin, draft["id"], [(draft["items"][0]["id"], "1")])
    assert (r.status_code, r.json()["detail"]) == (409, "purchase_order_not_open")

    other = await sent_order(api_client, world.admin, supplier, [(a["id"], "1", "1")])
    r = await receive(api_client, world.admin, other["id"], [(draft["items"][0]["id"], "1")])
    assert (r.status_code, r.json()["detail"]) == (404, "purchase_order_item_not_found")


async def test_update_cost_only_when_asked(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    supplier = await new_supplier(api_client, world.admin)
    a = await product(api_client, world.admin, sku="A", cost="100")
    b = await product(api_client, world.admin, sku="B", cost="100")
    order = await sent_order(
        api_client,
        world.admin,
        supplier,
        [(a["id"], "1", "12"), (b["id"], "1", "15")],
        currency="USD",
        exchange_rate="1000",
    )
    item_a, item_b = (i["id"] for i in order["items"])

    r = await receive(api_client, world.admin, order["id"], [(item_a, "1", True), (item_b, "1")])
    assert r.status_code == 201, r.text
    lines = {line["product_id"]: line for line in r.json()["receipts"][0]["items"]}
    assert lines[a["id"]]["cost_updated"] is True
    assert lines[b["id"]]["cost_updated"] is False

    updated = await _product(api_client, world, a["id"])
    assert updated["cost"] == "12000.0000"  # 12 dólares × 1000
    assert updated["sale_price"] == "20169.0000"  # con los impuestos por defecto: × 1.68075
    untouched = await _product(api_client, world, b["id"])
    assert (untouched["cost"], untouched["sale_price"]) == ("100.0000", "168.0750")

    log = await admin_db.scalar(
        select(AuditLog).where(
            AuditLog.action == "product.price_changed", AuditLog.entity_id == a["id"]
        )
    )
    await admin_db.commit()
    assert log is not None


async def test_cancel_keeps_what_arrived(api_client: httpx.AsyncClient, world: World) -> None:
    supplier = await new_supplier(api_client, world.admin)
    a = await product(api_client, world.admin, sku="A", stock="0")
    order = await sent_order(api_client, world.admin, supplier, [(a["id"], "10", "1")])
    item = order["items"][0]["id"]
    assert (await receive(api_client, world.admin, order["id"], [(item, "3")])).status_code == 201

    r = await api_client.post(
        f"{ORDERS}/{order['id']}/cancel", json={"reason": "   "}, headers=bearer(world.admin)
    )
    assert r.status_code == 422
    r = await api_client.post(
        f"{ORDERS}/{order['id']}/cancel",
        json={"reason": "El proveedor no tiene más"},
        headers=bearer(world.admin),
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "cancelled"
    assert r.json()["cancel_reason"] == "El proveedor no tiene más"
    assert (await _product(api_client, world, a["id"]))["stock_quantity"] == "3.000"
    r = await receive(api_client, world.admin, order["id"], [(item, "1")])
    assert (r.status_code, r.json()["detail"]) == (409, "purchase_order_not_open")


async def test_permissions_and_isolation(api_client: httpx.AsyncClient, world: World) -> None:
    supplier = await new_supplier(api_client, world.admin)
    a = await product(api_client, world.admin, sku="A")
    order = (await create_order(api_client, world.admin, supplier, [(a["id"], "1", "1")])).json()

    r = await create_order(api_client, world.cashier, supplier, [(a["id"], "1", "1")])
    assert r.status_code == 403
    assert (await api_client.get(ORDERS, headers=bearer(world.cashier))).status_code == 403
    assert (
        await api_client.get(f"{ORDERS}/{order['id']}", headers=bearer(world.owner))
    ).status_code == 200

    r = await api_client.get(f"{ORDERS}/{order['id']}", headers=bearer(world.other_owner))
    assert (r.status_code, r.json()["detail"]) == (404, "purchase_order_not_found")
    r = await api_client.post(f"{ORDERS}/{order['id']}/send", headers=bearer(world.other_owner))
    assert r.status_code == 404
    assert (await api_client.get(ORDERS, headers=bearer(world.other_owner))).json()["total"] == 0


async def test_app_role_cannot_delete_orders_or_edit_receipts(
    api_client: httpx.AsyncClient, world: World
) -> None:
    supplier = await new_supplier(api_client, world.admin)
    a = await product(api_client, world.admin, sku="A")
    order = await sent_order(api_client, world.admin, supplier, [(a["id"], "2", "1")])
    r = await receive(api_client, world.admin, order["id"], [(order["items"][0]["id"], "1")])
    assert r.status_code == 201

    for statement in (
        "delete from purchase_orders",
        "update purchase_receipts set notes = 'x'",
        "delete from purchase_receipt_items",
    ):
        with pytest.raises(DBAPIError) as excinfo:
            async with tenant_session(tenant_id=world.admin.tenant_id) as session:
                await session.execute(text(statement))
        assert isinstance(excinfo.value.orig, InsufficientPrivilege), statement
