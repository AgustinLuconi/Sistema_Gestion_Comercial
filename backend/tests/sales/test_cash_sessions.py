"""Caja: apertura, una sola abierta por persona, movimientos, cierre y visibilidad."""

import asyncio

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditLog
from tests.factories import bearer
from tests.sales.conftest import CASH, World, open_cash, product, sell


async def test_open_current_and_one_open_per_person(
    api_client: httpx.AsyncClient, world: World
) -> None:
    h = bearer(world.cashier)
    assert (await api_client.get(f"{CASH}/current", headers=h)).json() == {
        "detail": "cash_session_not_found"
    }
    opened = await open_cash(api_client, world.cashier, "1500.5")
    assert opened["status"] == "open"
    assert opened["opening_amount"] == "1500.50"
    assert opened["expected_cash"] == "1500.50"
    assert opened["sales_count"] == 0 and opened["payments"] == []

    again = await api_client.post(CASH, json={"opening_amount": "0"}, headers=h)
    assert (again.status_code, again.json()) == (409, {"detail": "cash_session_already_open"})

    current = await api_client.get(f"{CASH}/current", headers=h)
    assert current.status_code == 200 and current.json()["id"] == opened["id"]

    # Otra persona del mismo comercio abre la suya sin problema.
    await open_cash(api_client, world.admin)


async def test_concurrent_opens_leave_a_single_open_session(
    api_client: httpx.AsyncClient, world: World
) -> None:
    h = bearer(world.cashier)
    responses = await asyncio.gather(
        *(api_client.post(CASH, json={"opening_amount": "10"}, headers=h) for _ in range(4))
    )
    codes = sorted(r.status_code for r in responses)
    assert codes == [201, 409, 409, 409], [r.text for r in responses]


async def test_invalid_amounts_are_rejected(api_client: httpx.AsyncClient, world: World) -> None:
    h = bearer(world.cashier)
    for amount in ("-1", "1.001", "NaN", "abc", "1e20"):
        r = await api_client.post(CASH, json={"opening_amount": amount}, headers=h)
        assert r.status_code == 422, (amount, r.text)


async def test_movements_and_close_compute_expected_cash_and_difference(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.cashier)
    p = await product(api_client, world.admin, sku="A1")
    session = await open_cash(api_client, world.cashier, "1000")
    sid = session["id"]

    r = await sell(
        api_client, world.cashier, [(p["id"], "2")], [("cash", "300"), ("card", "36.15")]
    )
    assert r.status_code == 201, r.text
    r = await sell(api_client, world.cashier, [(p["id"], "1")], [("transfer", "168.08")])
    assert r.status_code == 201, r.text

    moved = await api_client.post(
        f"{CASH}/{sid}/movements",
        json={"kind": "cash_in", "amount": "50", "reason": "Cambio"},
        headers=h,
    )
    assert moved.status_code == 201, moved.text
    out = await api_client.post(
        f"{CASH}/{sid}/movements",
        json={"kind": "cash_out", "amount": "200", "reason": "Retiro a caja fuerte"},
        headers=h,
    )
    assert out.status_code == 201, out.text
    too_much = await api_client.post(
        f"{CASH}/{sid}/movements",
        json={"kind": "cash_out", "amount": "1150.01", "reason": "Más de lo que hay"},
        headers=h,
    )
    assert (too_much.status_code, too_much.json()) == (409, {"detail": "insufficient_cash"})
    blank = await api_client.post(
        f"{CASH}/{sid}/movements",
        json={"kind": "cash_in", "amount": "1", "reason": "   "},
        headers=h,
    )
    assert blank.status_code == 422

    current = (await api_client.get(f"{CASH}/current", headers=h)).json()
    # 1000 + 300 (efectivo) + 50 − 200
    assert current["expected_cash"] == "1150.00"
    assert current["sales_count"] == 2
    assert current["sales_total"] == "504.23"
    assert current["payments"] == [
        {"method": "card", "amount": "36.15"},
        {"method": "cash", "amount": "300.00"},
        {"method": "transfer", "amount": "168.08"},
    ]
    assert (current["cash_in"], current["cash_out"]) == ("50.00", "200.00")
    movements = (await api_client.get(f"{CASH}/{sid}/movements", headers=h)).json()
    assert [m["kind"] for m in movements] == ["cash_in", "cash_out"]

    closed = await api_client.post(
        f"{CASH}/{sid}/close", json={"counted_amount": "1140", "notes": "Faltan 10"}, headers=h
    )
    assert closed.status_code == 200, closed.text
    body = closed.json()
    assert body["status"] == "closed"
    assert (body["expected_amount"], body["counted_amount"], body["difference"]) == (
        "1150.00",
        "1140.00",
        "-10.00",
    )
    assert body["closing_notes"] == "Faltan 10"

    # Cerrada: no admite más ventas, movimientos ni un segundo cierre.
    r = await sell(api_client, world.cashier, [(p["id"], "1")], [("cash", "168.08")])
    assert (r.status_code, r.json()) == (409, {"detail": "cash_session_required"})
    again = await api_client.post(f"{CASH}/{sid}/close", json={"counted_amount": "0"}, headers=h)
    assert (again.status_code, again.json()) == (409, {"detail": "cash_session_closed"})
    late = await api_client.post(
        f"{CASH}/{sid}/movements",
        json={"kind": "cash_in", "amount": "1", "reason": "x"},
        headers=h,
    )
    assert (late.status_code, late.json()) == (409, {"detail": "cash_session_closed"})
    assert (await api_client.get(f"{CASH}/current", headers=h)).status_code == 404

    log = await admin_db.scalar(select(AuditLog).where(AuditLog.action == "cash_session.closed"))
    assert log is not None and log.data["difference"] == "-10.00"


async def test_cashier_sees_only_own_sessions_admin_sees_all(
    api_client: httpx.AsyncClient, world: World
) -> None:
    mine = await open_cash(api_client, world.cashier)
    theirs = await open_cash(api_client, world.admin)

    cashier = bearer(world.cashier)
    listed = (await api_client.get(CASH, headers=cashier)).json()
    assert [s["id"] for s in listed["items"]] == [mine["id"]] and listed["total"] == 1
    hidden = await api_client.get(f"{CASH}/{theirs['id']}", headers=cashier)
    assert (hidden.status_code, hidden.json()) == (404, {"detail": "cash_session_not_found"})
    close = await api_client.post(
        f"{CASH}/{theirs['id']}/close", json={"counted_amount": "0"}, headers=cashier
    )
    assert close.status_code == 404

    admin = bearer(world.admin)
    assert (await api_client.get(CASH, headers=admin)).json()["total"] == 2
    # La administración puede cerrar la caja de otra persona.
    r = await api_client.post(
        f"{CASH}/{mine['id']}/close", json={"counted_amount": "1000"}, headers=admin
    )
    assert r.status_code == 200 and r.json()["difference"] == "0.00"
    filtered = await api_client.get(CASH, params={"status": "open"}, headers=admin)
    assert [s["id"] for s in filtered.json()["items"]] == [theirs["id"]]


async def test_other_tenant_cannot_see_sessions(
    api_client: httpx.AsyncClient, world: World
) -> None:
    session = await open_cash(api_client, world.cashier)
    other = bearer(world.other_owner)
    assert (await api_client.get(f"{CASH}/{session['id']}", headers=other)).status_code == 404
    assert (await api_client.get(CASH, headers=other)).json()["total"] == 0
