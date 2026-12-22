"""Reportes: ventas, productos más vendidos, stock y compras; período, permisos y
aislamiento."""

from datetime import timedelta

import httpx

from app.modules.reports.service import today
from tests.factories import bearer
from tests.purchasing.conftest import new_supplier, receive, sent_order
from tests.reports.conftest import REPORTS, World
from tests.sales.conftest import SALES, open_cash, product, sell


async def test_sales_report_counts_completed_sales_and_voids(
    api_client: httpx.AsyncClient, world: World
) -> None:
    a = await product(api_client, world.admin, sku="A", stock="10")  # 168.075 c/u
    b = await product(api_client, world.admin, sku="B", stock="10", cost="10")  # 16.8075
    await open_cash(api_client, world.cashier)

    first = await sell(api_client, world.cashier, [(a["id"], "2")], [("cash", "336.15")])
    second = await sell(
        api_client,
        world.cashier,
        [(a["id"], "1"), (b["id"], "4")],
        [("card", "100"), ("transfer", "135.31")],  # 168.08 + 67.23
    )
    third = await sell(api_client, world.cashier, [(b["id"], "1")], [("cash", "16.81")])
    for r in (first, second, third):
        assert r.status_code == 201, r.text
    r = await api_client.post(
        f"{SALES}/{third.json()['id']}/void", json={"reason": "Error"}, headers=bearer(world.admin)
    )
    assert r.status_code == 200, r.text

    r = await api_client.get(f"{REPORTS}/sales", headers=bearer(world.admin))
    assert r.status_code == 200, r.text
    report = r.json()
    assert report["period"]["date_to"] == today().isoformat()
    assert report["sales_count"] == 2
    assert report["total"] == "571.46"
    assert report["average_ticket"] == "285.73"
    assert (report["voided_count"], report["voided_total"]) == (1, "16.81")
    assert report["payments"] == [
        {"method": "card", "amount": "100.00"},
        {"method": "cash", "amount": "336.15"},
        {"method": "transfer", "amount": "135.31"},
    ]
    assert len(report["by_day"]) == 30
    assert report["by_day"][-1] == {
        "day": today().isoformat(),
        "sales_count": 2,
        "total": "571.46",
    }
    assert all(d["sales_count"] == 0 for d in report["by_day"][:-1])

    # Un período que no incluye hoy no ve las ventas.
    yesterday = (today() - timedelta(days=1)).isoformat()
    r = await api_client.get(
        f"{REPORTS}/sales",
        params={"date_from": yesterday, "date_to": yesterday},
        headers=bearer(world.admin),
    )
    assert (r.json()["sales_count"], r.json()["total"], len(r.json()["by_day"])) == (
        0,
        "0.00",
        1,
    )

    r = await api_client.get(f"{REPORTS}/top-products", headers=bearer(world.admin))
    assert [(i["product_sku"], i["quantity"], i["total"]) for i in r.json()["items"]] == [
        ("A", "3.000", "504.23"),
        ("B", "4.000", "67.23"),
    ]
    r = await api_client.get(
        f"{REPORTS}/top-products",
        params={"order_by": "quantity", "limit": 1},
        headers=bearer(world.admin),
    )
    assert [i["product_sku"] for i in r.json()["items"]] == ["B"]


async def test_inventory_report(api_client: httpx.AsyncClient, world: World) -> None:
    await product(api_client, world.admin, sku="CERO", stock="0", name="Cero")
    await product(api_client, world.admin, sku="BAJO", stock="2", min_stock="5", name="Bajo")
    await product(api_client, world.admin, sku="OK", stock="10", cost="10", min_stock="5")
    inactive = await product(api_client, world.admin, sku="OFF", stock="7")
    r = await api_client.patch(
        f"/api/v1/products/{inactive['id']}",
        json={"status": "inactive"},
        headers=bearer(world.admin),
    )
    assert r.status_code == 200, r.text

    r = await api_client.get(f"{REPORTS}/inventory", headers=bearer(world.admin))
    assert r.status_code == 200, r.text
    report = r.json()
    assert (report["active_products"], report["out_of_stock_count"], report["low_stock_count"]) == (
        3,
        1,
        1,
    )
    assert report["value_at_cost"] == "300.00"  # 2 × 100 + 10 × 10
    assert report["value_at_sale_price"] == "504.23"  # 2 × 168.075 + 10 × 16.8075
    assert [a["sku"] for a in report["alerts"]] == ["CERO", "BAJO"]


async def test_purchases_report(api_client: httpx.AsyncClient, world: World) -> None:
    sur = await new_supplier(api_client, world.admin, "Sur")
    norte = await new_supplier(api_client, world.admin, "Norte")
    a = await product(api_client, world.admin, sku="A", stock="0")
    peso = await sent_order(api_client, world.admin, sur, [(a["id"], "10", "100")])
    dolar = await sent_order(
        api_client,
        world.admin,
        norte,
        [(a["id"], "2", "1.5")],
        currency="USD",
        exchange_rate="1000",
    )
    item = peso["items"][0]["id"]
    for qty in ("3", "2"):
        assert (
            await receive(api_client, world.admin, peso["id"], [(item, qty)])
        ).status_code == 201
    r = await receive(api_client, world.admin, dolar["id"], [(dolar["items"][0]["id"], "2")])
    assert r.status_code == 201

    r = await api_client.get(f"{REPORTS}/purchases", headers=bearer(world.admin))
    assert r.status_code == 200, r.text
    report = r.json()
    assert report["total_ars"] == "3500.00"
    assert [
        (s["supplier_name"], s["receipts_count"], s["total_ars"]) for s in report["suppliers"]
    ] == [("Norte", 1, "3000.00"), ("Sur", 2, "500.00")]


async def test_period_permissions_and_isolation(
    api_client: httpx.AsyncClient, world: World
) -> None:
    for path in ("sales", "top-products", "inventory", "purchases"):
        r = await api_client.get(f"{REPORTS}/{path}", headers=bearer(world.cashier))
        assert r.status_code == 403, path

    h = bearer(world.admin)
    r = await api_client.get(
        f"{REPORTS}/sales", params={"date_from": "2026-02-01", "date_to": "2026-01-01"}, headers=h
    )
    assert (r.status_code, r.json()["detail"]) == (422, "invalid_period")
    r = await api_client.get(
        f"{REPORTS}/sales", params={"date_from": "2025-01-01", "date_to": "2026-01-02"}, headers=h
    )
    assert (r.status_code, r.json()["detail"]) == (422, "period_too_long")
    r = await api_client.get(
        f"{REPORTS}/sales", params={"date_from": "2025-01-01", "date_to": "2026-01-01"}, headers=h
    )
    assert r.status_code == 200 and len(r.json()["by_day"]) == 366

    a = await product(api_client, world.admin, sku="A", stock="5")
    await open_cash(api_client, world.cashier)
    assert (
        await sell(api_client, world.cashier, [(a["id"], "1")], [("cash", "168.08")])
    ).status_code == 201
    other = await api_client.get(f"{REPORTS}/sales", headers=bearer(world.other_owner))
    assert other.json()["sales_count"] == 0
    other = await api_client.get(f"{REPORTS}/inventory", headers=bearer(world.other_owner))
    assert other.json()["active_products"] == 0
