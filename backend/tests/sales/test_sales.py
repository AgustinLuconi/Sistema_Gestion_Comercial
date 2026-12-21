"""Ventas: precio del producto, stock, pagos, numeración, anulación, permisos y aislamiento."""

import asyncio
from decimal import Decimal

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditLog
from app.modules.inventory.models import StockMovement
from tests.catalog.conftest import PRODUCTS
from tests.factories import bearer
from tests.inventory.conftest import ledger
from tests.sales.conftest import CASH, SALES, World, open_cash, product, sell


async def _stock(api_client: httpx.AsyncClient, world: World, product_id: str) -> str:
    r = await api_client.get(f"{PRODUCTS}/{product_id}", headers=bearer(world.admin))
    return str(r.json()["stock_quantity"])


async def test_sale_snapshots_prices_discounts_stock_and_numbers_tickets(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    a = await product(api_client, world.admin, sku="A", stock="5")
    b = await product(api_client, world.admin, sku="B", stock="10", cost="10")
    await open_cash(api_client, world.cashier)

    r = await sell(
        api_client,
        world.cashier,
        [(a["id"], "2"), (b["id"], "3")],
        [("cash", "386.57")],  # 2 × 168.075 = 336.15; 3 × 16.8075 = 50.4225 → 50.42
    )
    assert r.status_code == 201, r.text
    sale = r.json()
    assert sale["number"] == 1 and sale["status"] == "completed"
    assert sale["total"] == "386.57"
    assert [
        (i["product_sku"], i["quantity"], i["unit_price"], i["line_total"]) for i in sale["items"]
    ] == [
        ("A", "2.000", "168.0750", "336.15"),
        ("B", "3.000", "16.8075", "50.42"),
    ]
    assert sale["payments"] == [{"method": "cash", "amount": "386.57"}]

    assert await _stock(api_client, world, a["id"]) == "3.000"
    assert await _stock(api_client, world, b["id"]) == "7.000"
    stock, total, _ = await ledger(admin_db, a["id"])
    assert stock == total == Decimal(3)
    movement = await admin_db.scalar(
        select(StockMovement).where(
            StockMovement.product_id == a["id"], StockMovement.kind == "sale"
        )
    )
    assert movement is not None
    assert (movement.reference_type, str(movement.reference_id)) == ("sale", sale["id"])
    await admin_db.commit()

    second = await sell(api_client, world.cashier, [(a["id"], "1")], [("transfer", "168.08")])
    assert second.status_code == 201 and second.json()["number"] == 2

    # El ticket sigue igual aunque el producto cambie después.
    r = await api_client.patch(
        f"{PRODUCTS}/{a['id']}",
        json={"name": "Otro nombre", "cost": "500"},
        headers=bearer(world.admin),
    )
    assert r.status_code == 200, r.text
    again = (await api_client.get(f"{SALES}/{sale['id']}", headers=bearer(world.cashier))).json()
    assert again["items"][0]["product_name"] == "Producto A"
    assert again["items"][0]["unit_price"] == "168.0750"

    log = await admin_db.scalar(select(AuditLog).where(AuditLog.action == "sale.created"))
    assert log is not None and log.data["number"] == 1


async def test_cannot_sell_without_stock_and_nothing_changes(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    a = await product(api_client, world.admin, sku="A", stock="2")
    empty = await product(api_client, world.admin, sku="E", stock="0")
    await open_cash(api_client, world.cashier)

    r = await sell(
        api_client, world.cashier, [(a["id"], "1"), (empty["id"], "1")], [("cash", "336.16")]
    )
    assert (r.status_code, r.json()) == (409, {"detail": "insufficient_stock"})
    r = await sell(api_client, world.cashier, [(a["id"], "2.001")], [("cash", "336.32")])
    assert (r.status_code, r.json()) == (409, {"detail": "insufficient_stock"})

    # Nada quedó a medias: ni stock descontado, ni venta, ni número consumido.
    assert await _stock(api_client, world, a["id"]) == "2.000"
    listed = (await api_client.get(SALES, headers=bearer(world.cashier))).json()
    assert listed["total"] == 0
    ok = await sell(api_client, world.cashier, [(a["id"], "2")], [("cash", "336.15")])
    assert ok.status_code == 201 and ok.json()["number"] == 1
    stock, total, _ = await ledger(admin_db, a["id"])
    assert stock == total == Decimal(0)


async def test_sale_validations(api_client: httpx.AsyncClient, world: World) -> None:
    a = await product(api_client, world.admin, sku="A")
    inactive = await product(api_client, world.admin, sku="I", status="inactive", stock="0")
    h = bearer(world.cashier)

    r = await sell(api_client, world.cashier, [(a["id"], "1")], [("cash", "168.08")])
    assert (r.status_code, r.json()) == (409, {"detail": "cash_session_required"})
    await open_cash(api_client, world.cashier)

    cases = [
        ([(a["id"], "1")], [("cash", "168.07")], 422, "payments_mismatch"),
        ([(a["id"], "1")], [("cash", "100"), ("cash", "68.08")], 422, "duplicate_payment_method"),
        ([(a["id"], "1"), (a["id"], "1")], [("cash", "336.16")], 422, "duplicate_product"),
        (
            [("00000000-0000-0000-0000-000000000000", "1")],
            [("cash", "1")],
            404,
            "product_not_found",
        ),
        ([(inactive["id"], "1")], [("cash", "168.08")], 409, "product_not_available"),
    ]
    for items, payments, code, detail in cases:
        r = await sell(api_client, world.cashier, items, payments)
        assert (r.status_code, r.json()) == (code, {"detail": detail}), (items, payments)

    r = await sell(
        api_client,
        world.cashier,
        [(a["id"], "1")],
        [("cash", "168.08")],
        customer_id="00000000-0000-0000-0000-000000000000",
    )
    assert (r.status_code, r.json()) == (404, {"detail": "customer_not_found"})

    item = {"product_id": a["id"], "quantity": "1"}
    cash = {"method": "cash", "amount": "1"}
    for body in (
        {"items": [], "payments": [cash]},
        {"items": [item], "payments": []},
        {"items": [{**item, "quantity": "0"}], "payments": [cash]},
        {"items": [{**item, "quantity": "-1"}], "payments": [cash]},
        {"items": [{**item, "quantity": "1.0001"}], "payments": [cash]},
        {"items": [item], "payments": [{"method": "mp", "amount": "1"}]},
        {"items": [{**item, "price": "1"}], "payments": [cash]},
    ):
        assert (await api_client.post(SALES, json=body, headers=h)).status_code == 422, body


async def test_sale_with_customer(api_client: httpx.AsyncClient, world: World) -> None:
    a = await product(api_client, world.admin, sku="A")
    customer = await api_client.post(
        "/api/v1/customers",
        json={"name": "Cliente", "iva_condition": "consumidor_final"},
        headers=bearer(world.admin),
    )
    assert customer.status_code == 201, customer.text
    await open_cash(api_client, world.cashier)
    r = await sell(
        api_client,
        world.cashier,
        [(a["id"], "1")],
        [("cash", "168.08")],
        customer_id=customer.json()["id"],
    )
    assert r.status_code == 201 and r.json()["customer_id"] == customer.json()["id"]


async def test_void_restores_stock_and_cash_totals(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    a = await product(api_client, world.admin, sku="A", stock="5")
    session = await open_cash(api_client, world.cashier, "100")
    sale = (await sell(api_client, world.cashier, [(a["id"], "2")], [("cash", "336.15")])).json()

    # El cajero no anula.
    r = await api_client.post(
        f"{SALES}/{sale['id']}/void", json={"reason": "Error"}, headers=bearer(world.cashier)
    )
    assert r.status_code == 403
    h = bearer(world.admin)
    r = await api_client.post(f"{SALES}/{sale['id']}/void", json={"reason": " "}, headers=h)
    assert r.status_code == 422
    # Un producto desactivado después de la venta igual recibe la devolución.
    assert (
        await api_client.patch(f"{PRODUCTS}/{a['id']}", json={"status": "inactive"}, headers=h)
    ).status_code == 200

    voided = await api_client.post(
        f"{SALES}/{sale['id']}/void", json={"reason": "Cobro mal cargado"}, headers=h
    )
    assert voided.status_code == 200, voided.text
    body = voided.json()
    assert body["status"] == "voided" and body["void_reason"] == "Cobro mal cargado"
    assert body["voided_by"] == str(world.admin.user_id)
    assert await _stock(api_client, world, a["id"]) == "5.000"
    stock, total, _ = await ledger(admin_db, a["id"])
    assert stock == total == Decimal(5)

    again = await api_client.post(f"{SALES}/{sale['id']}/void", json={"reason": "x"}, headers=h)
    assert (again.status_code, again.json()) == (409, {"detail": "sale_already_voided"})

    current = (await api_client.get(f"{CASH}/current", headers=bearer(world.cashier))).json()
    assert current["id"] == session["id"]
    assert (current["sales_count"], current["voided_count"]) == (0, 1)
    assert current["expected_cash"] == "100.00" and current["payments"] == []

    log = await admin_db.scalar(select(AuditLog).where(AuditLog.action == "sale.voided"))
    assert log is not None and log.data["reason"] == "Cobro mal cargado"


async def test_cannot_void_after_the_cash_session_closed(
    api_client: httpx.AsyncClient, world: World
) -> None:
    a = await product(api_client, world.admin, sku="A")
    session = await open_cash(api_client, world.cashier, "0")
    sale = (await sell(api_client, world.cashier, [(a["id"], "1")], [("cash", "168.08")])).json()
    h = bearer(world.cashier)
    closed = await api_client.post(
        f"{CASH}/{session['id']}/close", json={"counted_amount": "168.08"}, headers=h
    )
    assert closed.status_code == 200 and closed.json()["difference"] == "0.00"
    r = await api_client.post(
        f"{SALES}/{sale['id']}/void", json={"reason": "Tarde"}, headers=bearer(world.admin)
    )
    assert (r.status_code, r.json()) == (409, {"detail": "cash_session_closed"})


async def test_visibility_of_sales(api_client: httpx.AsyncClient, world: World) -> None:
    a = await product(api_client, world.admin, sku="A")
    await open_cash(api_client, world.cashier)
    await open_cash(api_client, world.admin)
    mine = (await sell(api_client, world.cashier, [(a["id"], "1")], [("cash", "168.08")])).json()
    theirs = (await sell(api_client, world.admin, [(a["id"], "1")], [("card", "168.08")])).json()

    cashier = bearer(world.cashier)
    listed = (await api_client.get(SALES, headers=cashier)).json()
    assert [s["id"] for s in listed["items"]] == [mine["id"]]
    assert (await api_client.get(f"{SALES}/{theirs['id']}", headers=cashier)).status_code == 404

    admin = bearer(world.admin)
    listed = (await api_client.get(SALES, headers=admin)).json()
    assert [s["number"] for s in listed["items"]] == [2, 1]
    by_session = await api_client.get(
        SALES, params={"cash_session_id": mine["cash_session_id"]}, headers=admin
    )
    assert [s["id"] for s in by_session.json()["items"]] == [mine["id"]]

    other = bearer(world.other_owner)
    assert (await api_client.get(f"{SALES}/{mine['id']}", headers=other)).status_code == 404
    assert (await api_client.get(SALES, headers=other)).json()["total"] == 0


async def test_concurrent_sales_never_oversell_and_number_without_gaps(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    a = await product(api_client, world.admin, sku="A", stock="3")
    await open_cash(api_client, world.cashier)
    await open_cash(api_client, world.admin)
    sellers = [world.cashier, world.admin] * 3
    responses = await asyncio.gather(
        *(sell(api_client, m, [(a["id"], "1")], [("cash", "168.08")]) for m in sellers)
    )
    ok = [r.json() for r in responses if r.status_code == 201]
    rejected = [r.json() for r in responses if r.status_code != 201]
    assert len(ok) == 3, [r.text for r in responses]
    assert rejected == [{"detail": "insufficient_stock"}] * 3
    assert sorted(s["number"] for s in ok) == [1, 2, 3]
    stock, total, _ = await ledger(admin_db, a["id"])
    assert stock == total == Decimal(0)
