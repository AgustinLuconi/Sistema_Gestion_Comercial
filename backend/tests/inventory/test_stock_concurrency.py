"""Movimientos simultáneos sobre el mismo producto (Review Focus 2).

Cada petición corre en su propia unidad de trabajo y conexión (`asyncio.gather` sobre la API
real, sin pausas fijas). El saldo se lee con el producto bloqueado (`FOR UPDATE`): sin el
bloqueo, dos salidas leen el mismo saldo y ambas pasan, y entradas simultáneas se pisan.
Las carreras se repiten varias veces para que una regresión se vea de forma fiable.
"""

import asyncio
from decimal import Decimal
from uuid import UUID

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditLog
from app.core.errors import Conflict
from app.core.uow import unit_of_work
from app.modules.catalog.models import Product
from app.modules.inventory import service as inventory_service
from app.modules.inventory.models import MovementKind
from tests.catalog.conftest import PRODUCTS
from tests.factories import bearer
from tests.inventory.conftest import World, ledger, move, movements_url, stocked_product

ROUNDS = 10


async def _actions(db: AsyncSession, product_id: str) -> list[str]:
    """Acciones auditadas del producto, en el orden en que se registraron."""
    db.expire_all()
    rows = await db.scalars(
        select(AuditLog.action).where(AuditLog.entity_id == product_id).order_by(AuditLog.id)
    )
    actions = list(rows.all())
    await db.commit()
    return actions


async def test_two_outs_over_balance_one_wins(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    for i in range(ROUNDS):
        product = await stocked_product(
            api_client, world.admin, category_name=f"C{i}", sku=f"OUT-{i}", initial="10"
        )
        pid = product["id"]
        a, b = await asyncio.gather(
            move(api_client, world.admin, pid, "adjustment_out", "6", "Salida A"),
            move(api_client, world.owner, pid, "adjustment_out", "6", "Salida B"),
        )
        assert sorted((a.status_code, b.status_code)) == [201, 409], (i, a.text, b.text)
        loser = a if a.status_code == 409 else b
        assert loser.json() == {"detail": "insufficient_stock"}
        assert await ledger(admin_db, pid) == (Decimal(4), Decimal(4), 2), i


async def test_twenty_concurrent_ins_all_count(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    for i in range(3):
        product = await stocked_product(
            api_client, world.admin, category_name=f"C{i}", sku=f"IN-{i}"
        )
        pid = product["id"]
        responses = await asyncio.gather(
            *(move(api_client, world.admin, pid, "adjustment_in", "1", f"E{n}") for n in range(20))
        )
        assert [r.status_code for r in responses] == [201] * 20, i
        assert await ledger(admin_db, pid) == (Decimal(20), Decimal(20), 20), i
        # cada movimiento dejó un saldo distinto: 1, 2, ..., 20 (ninguno se pisó)
        balances = sorted(Decimal(r.json()["balance_after"]) for r in responses)
        assert balances == [Decimal(n) for n in range(1, 21)], i
        # y el historial, del más nuevo al más viejo, encadena los saldos
        history = await api_client.get(
            movements_url(pid), params={"page_size": 50}, headers=bearer(world.admin)
        )
        chain = [m["balance_after"] for m in history.json()["items"]]
        assert chain == [f"{n}.000" for n in range(20, 0, -1)], i


async def test_concurrent_initials_only_one_is_recorded(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    for i in range(ROUNDS):
        product = await stocked_product(
            api_client, world.admin, category_name=f"C{i}", sku=f"INI-{i}"
        )
        pid = product["id"]
        a, b = await asyncio.gather(
            move(api_client, world.admin, pid, "initial", "5", None),
            move(api_client, world.owner, pid, "initial", "7", None),
        )
        assert sorted((a.status_code, b.status_code)) == [201, 409], (i, a.text, b.text)
        winner, loser = (a, b) if a.status_code == 201 else (b, a)
        assert loser.json() == {"detail": "initial_not_allowed"}
        qty = Decimal(winner.json()["quantity"])
        assert await ledger(admin_db, pid) == (qty, qty, 1), i


async def test_movement_racing_delete_never_moves_a_deleted_product(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    for i in range(ROUNDS):
        product = await stocked_product(
            api_client, world.admin, category_name=f"C{i}", sku=f"DEL-{i}", initial="5"
        )
        pid = product["id"]
        deleted, moved = await asyncio.gather(
            api_client.delete(f"{PRODUCTS}/{pid}", headers=h),
            move(api_client, world.admin, pid, "adjustment_in", "1"),
        )
        assert deleted.status_code == 204
        assert moved.status_code in (201, 404), moved.text
        expected = Decimal(6) if moved.status_code == 201 else Decimal(5)
        count = 2 if moved.status_code == 201 else 1
        assert await ledger(admin_db, pid) == (expected, expected, count), i
        if moved.status_code == 201:
            # válido solo si el movimiento se aplicó antes del borrado
            assert await _actions(admin_db, pid) == [
                "product.created",
                "stock.adjusted",
                "stock.adjusted",
                "product.deleted",
            ], i


async def test_movement_racing_deactivation_never_moves_an_inactive_product(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    for i in range(ROUNDS):
        product = await stocked_product(
            api_client, world.admin, category_name=f"C{i}", sku=f"INA-{i}", initial="5"
        )
        pid = product["id"]
        patched, moved = await asyncio.gather(
            api_client.patch(f"{PRODUCTS}/{pid}", json={"status": "inactive"}, headers=h),
            move(api_client, world.admin, pid, "adjustment_out", "1"),
        )
        assert patched.status_code == 200
        assert moved.status_code in (201, 409), moved.text
        if moved.status_code == 409:
            assert moved.json() == {"detail": "product_not_available"}
        expected = Decimal(4) if moved.status_code == 201 else Decimal(5)
        stock, total, _ = await ledger(admin_db, pid)
        assert stock == total == expected, i
        if moved.status_code == 201:
            # válido solo si el movimiento se aplicó antes de desactivarlo
            assert await _actions(admin_db, pid) == [
                "product.created",
                "stock.adjusted",
                "stock.adjusted",
                "product.updated",
            ], i


async def test_locked_read_ignores_a_stale_copy_in_the_session(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    """Si el producto ya estaba cargado en la sesión (sin bloqueo) y otro lo movió después,
    la lectura bloqueada trae el saldo vigente y no la copia vieja del mapa de identidad."""
    product = await stocked_product(api_client, world.admin, initial="10")
    pid = UUID(product["id"])
    async with unit_of_work(tenant_id=world.admin.tenant_id, user_id=world.admin.user_id) as uow:
        # referencia fuerte: el mapa de identidad de la sesión guarda referencias débiles
        stale = await uow.session.get(Product, pid)
        assert stale is not None and stale.stock_quantity == Decimal(10)
        # otra transacción saca 6 y confirma
        other = await move(api_client, world.owner, str(pid), "adjustment_out", "6", "Otra caja")
        assert other.status_code == 201
        try:
            await inventory_service.record_movement(
                uow, world.admin.user_id, pid, MovementKind.adjustment_out, Decimal(6), "Esta"
            )
        except Conflict as exc:
            assert exc.code == "insufficient_stock"
        else:
            raise AssertionError("usó el saldo viejo (10) en vez del vigente (4)")
        assert stale.stock_quantity == Decimal(4)  # la lectura bloqueada la refrescó
    assert await ledger(admin_db, str(pid)) == (Decimal(4), Decimal(4), 2)
