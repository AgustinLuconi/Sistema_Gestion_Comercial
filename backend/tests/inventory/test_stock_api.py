"""Movimientos de stock por la API: alta con stock inicial, ajustes, historial y permisos."""

from decimal import Decimal
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditLog
from app.modules.catalog.models import Product
from app.modules.inventory.models import StockMovement
from tests.catalog.conftest import PRODUCTS, create_product, new_category, product_body
from tests.factories import Member, bearer
from tests.inventory.conftest import World, ledger, move, movements_url, stocked_product

MOVEMENT_KEYS = {
    "id",
    "product_id",
    "kind",
    "quantity",
    "balance_after",
    "reason",
    "reference_type",
    "reference_id",
    "created_by",
    "created_at",
}


async def _movements(db: AsyncSession, product_id: str) -> list[StockMovement]:
    db.expire_all()
    rows = await db.scalars(
        select(StockMovement)
        .where(StockMovement.product_id == product_id)
        .order_by(StockMovement.created_at)
    )
    result = list(rows.all())
    await db.commit()
    return result


async def _product_count(db: AsyncSession) -> int:
    db.expire_all()
    count = len((await db.scalars(select(Product.id))).all())
    await db.commit()
    return count


# --- Alta de producto con stock inicial --------------------------------------------------------


async def test_create_without_initial_stock_has_no_movements(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    product = await stocked_product(api_client, world.admin)
    assert product["stock_quantity"] == "0.000"
    assert await ledger(admin_db, product["id"]) == (Decimal(0), Decimal(0), 0)


async def test_create_with_initial_stock_records_initial_movement(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    product = await stocked_product(api_client, world.admin, initial="12.5")
    assert product["stock_quantity"] == "12.500"
    (movement,) = await _movements(admin_db, product["id"])
    assert movement.kind == "initial"
    assert movement.quantity == Decimal("12.5")
    assert movement.balance_after == Decimal("12.5")
    assert movement.reason is None
    assert movement.created_by == world.admin.user_id
    assert (movement.reference_type, movement.reference_id) == (None, None)
    assert await ledger(admin_db, product["id"]) == (Decimal("12.5"), Decimal("12.5"), 1)


async def test_initial_stock_failure_leaves_no_product(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    """Un producto inactivo no admite movimientos: el alta con stock inicial falla entera."""
    category = await new_category(api_client, world.admin)
    r = await create_product(
        api_client, world.admin, category, status="inactive", initial_stock="5"
    )
    assert (r.status_code, r.json()) == (409, {"detail": "product_not_available"})
    assert await _product_count(admin_db) == 0
    # el SKU sigue libre: nada quedó a medio crear
    ok = await create_product(api_client, world.admin, category, initial_stock="5")
    assert ok.status_code == 201, ok.text


async def test_initial_stock_failure_after_insert_rolls_back_product(
    api_client: httpx.AsyncClient,
    world: World,
    admin_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Si el movimiento falla después de insertar el producto, no queda ni el producto ni su
    auditoría (una sola transacción)."""
    from app.modules.inventory import repository

    async def broken_add(self: object, movement: object) -> None:
        raise RuntimeError("fallo simulado al guardar el movimiento")

    monkeypatch.setattr(repository.StockMovementRepository, "add", broken_add)
    category = await new_category(api_client, world.admin)
    with pytest.raises(RuntimeError, match="fallo simulado"):
        await create_product(api_client, world.admin, category, initial_stock="5")
    assert await _product_count(admin_db) == 0
    admin_db.expire_all()
    actions = (await admin_db.scalars(select(AuditLog.action))).all()
    await admin_db.commit()
    assert "product.created" not in actions


@pytest.mark.parametrize("bad", ["-1", "NaN", "Infinity", "1.0001", "100000000000", "abc", None])
async def test_initial_stock_must_be_a_valid_quantity(
    api_client: httpx.AsyncClient, world: World, bad: str | None
) -> None:
    category = await new_category(api_client, world.admin)
    r = await create_product(api_client, world.admin, category, initial_stock=bad)
    assert r.status_code == 422, r.text


async def test_initial_stock_is_not_editable(api_client: httpx.AsyncClient, world: World) -> None:
    product = await stocked_product(api_client, world.admin, initial="3")
    r = await api_client.patch(
        f"{PRODUCTS}/{product['id']}", json={"initial_stock": "9"}, headers=bearer(world.admin)
    )
    assert r.status_code == 422


# --- Movimientos -------------------------------------------------------------------------------


async def test_initial_movement_on_product_without_movements(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    product = await stocked_product(api_client, world.admin)
    r = await move(api_client, world.admin, product["id"], "initial", "7", reason=None)
    assert r.status_code == 201, r.text
    body = r.json()
    assert set(body) == MOVEMENT_KEYS
    assert (body["kind"], body["quantity"], body["balance_after"]) == ("initial", "7.000", "7.000")
    assert body["product_id"] == product["id"]
    assert body["created_by"] == str(world.admin.user_id)
    assert await ledger(admin_db, product["id"]) == (Decimal(7), Decimal(7), 1)


async def test_initial_rejected_once_product_has_movements(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    with_initial = await stocked_product(api_client, world.admin, initial="4")
    r = await move(api_client, world.admin, with_initial["id"], "initial", "1")
    assert (r.status_code, r.json()) == (409, {"detail": "initial_not_allowed"})

    adjusted = await stocked_product(
        api_client, world.admin, category_name="Otra", sku="ADJ-1", initial="0"
    )
    assert (
        await move(api_client, world.admin, adjusted["id"], "adjustment_in", "2")
    ).status_code == 201
    r = await move(api_client, world.admin, adjusted["id"], "initial", "1")
    assert (r.status_code, r.json()) == (409, {"detail": "initial_not_allowed"})
    assert await ledger(admin_db, adjusted["id"]) == (Decimal(2), Decimal(2), 1)


async def test_adjustments_update_balance_and_balance_after(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    product = await stocked_product(api_client, world.admin, initial="10")
    pid = product["id"]

    r_in = await move(api_client, world.admin, pid, "adjustment_in", "2.250", "Compra sin orden")
    assert r_in.status_code == 201, r_in.text
    assert (r_in.json()["quantity"], r_in.json()["balance_after"]) == ("2.250", "12.250")
    assert r_in.json()["reason"] == "Compra sin orden"

    r_out = await move(api_client, world.owner, pid, "adjustment_out", "12.25", "Rotura")
    assert r_out.status_code == 201, r_out.text
    # la salida se guarda con signo negativo
    assert (r_out.json()["quantity"], r_out.json()["balance_after"]) == ("-12.250", "0.000")
    assert r_out.json()["created_by"] == str(world.owner.user_id)

    detail = await api_client.get(f"{PRODUCTS}/{pid}", headers=bearer(world.admin))
    assert detail.json()["stock_quantity"] == "0.000"
    assert await ledger(admin_db, pid) == (Decimal(0), Decimal(0), 3)


async def test_out_beyond_balance_is_rejected_without_changes(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    product = await stocked_product(api_client, world.admin, initial="5")
    r = await move(api_client, world.admin, product["id"], "adjustment_out", "5.001", "Merma")
    assert (r.status_code, r.json()) == (409, {"detail": "insufficient_stock"})
    assert await ledger(admin_db, product["id"]) == (Decimal(5), Decimal(5), 1)


@pytest.mark.parametrize("kind", ["adjustment_in", "adjustment_out"])
@pytest.mark.parametrize("reason", [None, "", "   "])
async def test_adjustments_require_reason(
    api_client: httpx.AsyncClient,
    world: World,
    admin_db: AsyncSession,
    kind: str,
    reason: str | None,
) -> None:
    product = await stocked_product(api_client, world.admin, initial="5")
    body: dict[str, Any] = {"kind": kind, "quantity": "1"}
    if reason is not None:
        body["reason"] = reason
    r = await api_client.post(movements_url(product["id"]), json=body, headers=bearer(world.admin))
    assert (r.status_code, r.json()) == (422, {"detail": "reason_required"})
    assert await ledger(admin_db, product["id"]) == (Decimal(5), Decimal(5), 1)


@pytest.mark.parametrize(
    "body",
    [
        {"kind": "adjustment_in", "quantity": "0", "reason": "x"},
        {"kind": "adjustment_in", "quantity": "-1", "reason": "x"},
        {"kind": "adjustment_out", "quantity": "-1", "reason": "x"},
        {"kind": "adjustment_in", "quantity": "1.0001", "reason": "x"},
        {"kind": "adjustment_in", "quantity": "NaN", "reason": "x"},
        {"kind": "adjustment_in", "quantity": "Infinity", "reason": "x"},
        {"kind": "adjustment_in", "quantity": "100000000000", "reason": "x"},
        {"kind": "adjustment_in", "reason": "x"},
        {"kind": "sale", "quantity": "1", "reason": "x"},
        {"kind": "purchase_receipt", "quantity": "1", "reason": "x"},
        {"quantity": "1", "reason": "x"},
        {"kind": "adjustment_in", "quantity": "1", "reason": "x" * 501},
        {"kind": "adjustment_in", "quantity": "1", "reason": "con\x00nul"},
        {"kind": "adjustment_in", "quantity": "1", "reason": "x", "balance_after": "99"},
        {"kind": "adjustment_in", "quantity": "1", "reason": "x", "reference_id": "abc"},
    ],
)
async def test_invalid_movement_bodies_are_422(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession, body: dict[str, Any]
) -> None:
    product = await stocked_product(api_client, world.admin, initial="5")
    r = await api_client.post(movements_url(product["id"]), json=body, headers=bearer(world.admin))
    assert r.status_code == 422, r.text
    assert await ledger(admin_db, product["id"]) == (Decimal(5), Decimal(5), 1)


async def test_balance_out_of_range_is_422(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    product = await stocked_product(api_client, world.admin, initial="99999999999")
    r = await move(api_client, world.admin, product["id"], "adjustment_in", "1", "Recuento")
    assert (r.status_code, r.json()) == (422, {"detail": "stock_out_of_range"})
    assert await ledger(admin_db, product["id"]) == (
        Decimal("99999999999"),
        Decimal("99999999999"),
        1,
    )


async def test_inactive_product_rejects_movements(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    product = await stocked_product(api_client, world.admin, initial="5")
    h = bearer(world.admin)
    patched = await api_client.patch(
        f"{PRODUCTS}/{product['id']}", json={"status": "inactive"}, headers=h
    )
    assert patched.status_code == 200
    for kind in ("adjustment_in", "adjustment_out"):
        r = await move(api_client, world.admin, product["id"], kind, "1")
        assert (r.status_code, r.json()) == (409, {"detail": "product_not_available"})
    assert await ledger(admin_db, product["id"]) == (Decimal(5), Decimal(5), 1)
    # su historial se puede seguir consultando
    history = await api_client.get(movements_url(product["id"]), headers=h)
    assert history.status_code == 200 and history.json()["total"] == 1


async def test_deleted_or_unknown_product_is_404(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    product = await stocked_product(api_client, world.admin, initial="5")
    h = bearer(world.admin)
    assert (await api_client.delete(f"{PRODUCTS}/{product['id']}", headers=h)).status_code == 204
    for pid in (product["id"], "00000000-0000-0000-0000-000000000000"):
        r = await move(api_client, world.admin, pid, "adjustment_in", "1")
        assert (r.status_code, r.json()) == (404, {"detail": "product_not_found"})
        history = await api_client.get(movements_url(pid), headers=h)
        assert (history.status_code, history.json()) == (404, {"detail": "product_not_found"})
    # el movimiento previo al borrado se conserva
    assert await ledger(admin_db, product["id"]) == (Decimal(5), Decimal(5), 1)


async def test_other_tenant_product_is_404(api_client: httpx.AsyncClient, world: World) -> None:
    product = await stocked_product(api_client, world.admin, initial="5")
    r = await move(api_client, world.other_owner, product["id"], "adjustment_out", "1")
    assert (r.status_code, r.json()) == (404, {"detail": "product_not_found"})
    history = await api_client.get(movements_url(product["id"]), headers=bearer(world.other_owner))
    assert (history.status_code, history.json()) == (404, {"detail": "product_not_found"})


# --- Historial ---------------------------------------------------------------------------------


async def test_history_is_paginated_newest_first(
    api_client: httpx.AsyncClient, world: World
) -> None:
    product = await stocked_product(api_client, world.admin, initial="1")
    pid = product["id"]
    for i in range(1, 6):
        assert (
            await move(api_client, world.admin, pid, "adjustment_in", str(i), f"E{i}")
        ).status_code == 201
    h = bearer(world.admin)

    first = await api_client.get(movements_url(pid), params={"page_size": 4}, headers=h)
    assert first.status_code == 200
    page = first.json()
    assert (page["total"], page["page"], page["page_size"]) == (6, 1, 4)
    assert [m["reason"] for m in page["items"]] == ["E5", "E4", "E3", "E2"]
    assert [m["balance_after"] for m in page["items"]] == ["16.000", "11.000", "7.000", "4.000"]
    assert all(set(m) == MOVEMENT_KEYS for m in page["items"])

    second = await api_client.get(movements_url(pid), params={"page_size": 4, "page": 2}, headers=h)
    assert [(m["kind"], m["reason"]) for m in second.json()["items"]] == [
        ("adjustment_in", "E1"),
        ("initial", None),
    ]

    # el historial es solo del producto pedido
    other = await stocked_product(
        api_client, world.admin, category_name="Otra", sku="OTRO", initial="3"
    )
    assert (await api_client.get(movements_url(other["id"]), headers=h)).json()["total"] == 1


@pytest.mark.parametrize("params", [{"page": 0}, {"page_size": 0}, {"page_size": 201}])
async def test_history_rejects_bad_paging(
    api_client: httpx.AsyncClient, world: World, params: dict[str, int]
) -> None:
    product = await stocked_product(api_client, world.admin, initial="1")
    r = await api_client.get(
        movements_url(product["id"]), params=params, headers=bearer(world.admin)
    )
    assert r.status_code == 422


# --- Auditoría ---------------------------------------------------------------------------------


async def test_adjustment_is_audited_with_old_and_new_balance(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    product = await stocked_product(api_client, world.admin, initial="10")
    r = await move(api_client, world.admin, product["id"], "adjustment_out", "3.5", "Vencido")
    assert r.status_code == 201
    admin_db.expire_all()
    logs = list(
        (
            await admin_db.scalars(
                select(AuditLog)
                .where(AuditLog.action == "stock.adjusted", AuditLog.entity_id == product["id"])
                .order_by(AuditLog.id)
            )
        ).all()
    )
    await admin_db.commit()
    assert [log.entity for log in logs] == ["product", "product"]
    initial, out = logs
    assert initial.data == {
        "movement_id": initial.data["movement_id"],
        "kind": "initial",
        "quantity": "10.000",
        "reason": None,
        "stock_quantity": {"old": "0.000", "new": "10.000"},
    }
    assert out.data == {
        "movement_id": r.json()["id"],
        "kind": "adjustment_out",
        "quantity": "-3.500",
        "reason": "Vencido",
        "stock_quantity": {"old": "10.000", "new": "6.500"},
    }
    assert out.actor_user_id == world.admin.user_id
    assert out.tenant_id == world.admin.tenant_id


async def test_rejected_movement_writes_no_audit(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    product = await stocked_product(api_client, world.admin, initial="1")
    assert (
        await move(api_client, world.admin, product["id"], "adjustment_out", "2")
    ).status_code == 409
    admin_db.expire_all()
    actions = (
        await admin_db.scalars(select(AuditLog.action).where(AuditLog.entity_id == product["id"]))
    ).all()
    await admin_db.commit()
    assert sorted(actions) == ["product.created", "stock.adjusted"]  # solo el alta y el inicial


# --- Permisos ----------------------------------------------------------------------------------


@pytest.mark.parametrize("role", ["admin", "owner"])
async def test_admin_and_owner_can_use_both_endpoints(
    api_client: httpx.AsyncClient, world: World, role: str
) -> None:
    member: Member = getattr(world, role)
    product = await stocked_product(api_client, world.admin, initial="5")
    assert (await move(api_client, member, product["id"], "adjustment_in", "1")).status_code == 201
    history = await api_client.get(movements_url(product["id"]), headers=bearer(member))
    assert history.status_code == 200
    assert history.json()["total"] == 2


async def test_cashier_is_forbidden_on_both_endpoints(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    product = await stocked_product(api_client, world.admin, initial="5")
    hc = bearer(world.cashier)
    for pid in (product["id"], "00000000-0000-0000-0000-000000000000"):
        r = await move(api_client, world.cashier, pid, "adjustment_out", "1")
        assert (r.status_code, r.json()) == (403, {"detail": "forbidden"})
        history = await api_client.get(movements_url(pid), headers=hc)
        assert (history.status_code, history.json()) == (403, {"detail": "forbidden"})
    assert await ledger(admin_db, product["id"]) == (Decimal(5), Decimal(5), 1)


async def test_cashier_cannot_create_product_with_initial_stock(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    category = await new_category(api_client, world.admin)
    r = await api_client.post(
        PRODUCTS,
        json=product_body(category, initial_stock="5"),
        headers=bearer(world.cashier),
    )
    assert (r.status_code, r.json()) == (403, {"detail": "forbidden"})
    assert await _product_count(admin_db) == 0


async def test_cashier_product_view_does_not_expose_movements(
    api_client: httpx.AsyncClient, world: World
) -> None:
    """El cajero ve el saldo (parte de su vista) pero nada del historial: ni motivos, ni
    autores, ni ids de movimientos, en la lista ni en el detalle."""
    product = await stocked_product(api_client, world.admin, initial="8")
    r = await move(api_client, world.admin, product["id"], "adjustment_out", "1", "Motivo-Secreto")
    movement_id = r.json()["id"]
    hc = bearer(world.cashier)
    responses = [
        await api_client.get(PRODUCTS, headers=hc),
        await api_client.get(f"{PRODUCTS}/{product['id']}", headers=hc),
        await api_client.get(PRODUCTS, params={"sort": "-stock_quantity"}, headers=hc),
    ]
    for resp in responses:
        assert resp.status_code == 200
        for fragment in ("Motivo-Secreto", movement_id, "balance_after", "adjustment_out"):
            assert fragment not in resp.text
    detail: dict[str, Any] = responses[1].json()
    assert detail["stock_quantity"] == "7.000"
    assert "cost" not in detail
