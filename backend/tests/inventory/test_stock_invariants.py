"""Invariantes del libro de stock: saldo = suma de movimientos, saldos encadenados, nunca
negativo, y el libro no se modifica ni se borra (ni siquiera con acceso directo a la base)."""

import random
from decimal import Decimal

import httpx
import pytest
from psycopg.errors import CheckViolation, InsufficientPrivilege, UniqueViolation
from sqlalchemy import delete, select, text, update
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import tenant_session
from app.modules.inventory.models import INITIAL_STOCK_INDEX, StockMovement
from tests.factories import bearer
from tests.inventory.conftest import World, ledger, move, movements_url, stocked_product

SEED = 20261206
STEPS = 120


async def test_random_sequence_keeps_balance_equal_to_ledger(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    rng = random.Random(SEED)
    product = await stocked_product(api_client, world.admin, initial="3")
    pid = product["id"]
    expected = Decimal(3)
    outcomes: dict[int, int] = {}

    for step in range(STEPS):
        choice = rng.random()
        qty = Decimal(rng.randint(1, 4000)) / 1000  # 0.001 .. 4.000
        if choice < 0.40:
            kind, reason = "adjustment_in", f"in-{step}"
        elif choice < 0.85:
            kind, reason = "adjustment_out", f"out-{step}"
        elif choice < 0.92:
            kind, reason = "adjustment_out", None  # sin motivo: 422
        else:
            kind, reason = "initial", None  # ya hay movimientos: 409
        r = await move(api_client, world.admin, pid, kind, str(qty), reason)
        outcomes[r.status_code] = outcomes.get(r.status_code, 0) + 1

        if kind == "initial":
            assert (r.status_code, r.json()) == (409, {"detail": "initial_not_allowed"})
        elif reason is None:
            assert (r.status_code, r.json()) == (422, {"detail": "reason_required"})
        elif kind == "adjustment_out" and qty > expected:
            assert (r.status_code, r.json()) == (409, {"detail": "insufficient_stock"})
        else:
            assert r.status_code == 201, (step, r.text)
            expected += qty if kind == "adjustment_in" else -qty
            assert Decimal(r.json()["balance_after"]) == expected

        stock, total, _ = await ledger(admin_db, pid)
        assert stock == total == expected, step
        assert stock >= 0

    # la secuencia ejercitó todos los caminos
    assert {201, 409, 422} <= outcomes.keys(), outcomes

    # el historial, del más viejo al más nuevo, encadena: saldo_n = saldo_(n-1) + cantidad_n
    history = await api_client.get(
        movements_url(pid), params={"page_size": 200}, headers=bearer(world.admin)
    )
    items = list(reversed(history.json()["items"]))
    assert history.json()["total"] == len(items) == outcomes[201] + 1
    running = Decimal(0)
    for m in items:
        running += Decimal(m["quantity"])
        assert Decimal(m["balance_after"]) == running
        assert Decimal(m["quantity"]) != 0
        assert (Decimal(m["quantity"]) > 0) == (m["kind"] != "adjustment_out")
    assert running == expected


# --- Libro de solo agregado y restricciones de la tabla ----------------------------------------


async def _a_movement(api_client: httpx.AsyncClient, world: World) -> StockMovement:
    product = await stocked_product(api_client, world.admin, initial="5")
    async with tenant_session(tenant_id=world.admin.tenant_id) as session:
        movement = await session.scalar(
            select(StockMovement).where(StockMovement.product_id == product["id"])
        )
    assert movement is not None
    return movement


def _assert_permission_denied(excinfo: pytest.ExceptionInfo[DBAPIError]) -> None:
    # Una violación de RLS también es SQLSTATE 42501: se exige el mensaje de falta de privilegio
    # sobre la tabla para no confundir el REVOKE con RLS.
    assert isinstance(excinfo.value.orig, InsufficientPrivilege)
    assert "permission denied for table stock_movements" in str(excinfo.value.orig)


async def test_app_role_cannot_update_movements(
    api_client: httpx.AsyncClient, world: World
) -> None:
    movement = await _a_movement(api_client, world)
    with pytest.raises(DBAPIError) as excinfo:
        async with tenant_session(tenant_id=world.admin.tenant_id) as session:
            await session.execute(
                update(StockMovement)
                .where(StockMovement.id == movement.id)
                .values(quantity=Decimal(500), balance_after=Decimal(500))
            )
    _assert_permission_denied(excinfo)


async def test_app_role_cannot_delete_movements(
    api_client: httpx.AsyncClient, world: World
) -> None:
    movement = await _a_movement(api_client, world)
    with pytest.raises(DBAPIError) as excinfo:
        async with tenant_session(tenant_id=world.admin.tenant_id) as session:
            await session.execute(delete(StockMovement).where(StockMovement.id == movement.id))
    _assert_permission_denied(excinfo)


async def test_app_role_cannot_truncate_movements(
    api_client: httpx.AsyncClient, world: World
) -> None:
    await _a_movement(api_client, world)
    with pytest.raises(DBAPIError) as excinfo:
        async with tenant_session(tenant_id=world.admin.tenant_id) as session:
            await session.execute(text("truncate stock_movements"))
    _assert_permission_denied(excinfo)


@pytest.mark.parametrize(
    ("kind", "quantity", "reason"),
    [
        pytest.param("adjustment_in", "0", "x", id="cero"),
        pytest.param("adjustment_in", "-1", "x", id="entrada-negativa"),
        pytest.param("initial", "-1", None, id="inicial-negativo"),
        pytest.param("adjustment_out", "1", "x", id="salida-positiva"),
        pytest.param("adjustment_in", "1", None, id="ajuste-sin-motivo"),
        pytest.param("adjustment_out", "-1", "  ", id="ajuste-motivo-en-blanco"),
        pytest.param("purchase", "1", "x", id="tipo-desconocido"),
        pytest.param("sale", "-1", None, id="venta-sin-referencia"),
        pytest.param("sale", "1", None, id="venta-positiva"),
        pytest.param("sale_void", "-1", None, id="anulacion-negativa"),
        pytest.param("purchase_receipt", "1", None, id="recepcion-sin-referencia"),
        pytest.param("purchase_receipt", "-1", None, id="recepcion-negativa"),
    ],
)
async def test_table_checks_reject_incoherent_rows(
    api_client: httpx.AsyncClient,
    world: World,
    kind: str,
    quantity: str,
    reason: str | None,
) -> None:
    """Las CHECK de la tabla sostienen las reglas aunque se escriba sin pasar por el service."""
    movement = await _a_movement(api_client, world)
    with pytest.raises(DBAPIError) as excinfo:
        async with tenant_session(tenant_id=world.admin.tenant_id) as session:
            session.add(
                StockMovement(
                    tenant_id=movement.tenant_id,
                    product_id=movement.product_id,
                    kind=kind,
                    quantity=Decimal(quantity),
                    balance_after=Decimal(10),
                    reason=reason,
                    created_by=movement.created_by,
                )
            )
            await session.flush()
    assert isinstance(excinfo.value.orig, CheckViolation)


async def test_table_rejects_negative_balance_and_half_reference(
    api_client: httpx.AsyncClient, world: World
) -> None:
    movement = await _a_movement(api_client, world)
    for over in ({"balance_after": Decimal(-1)}, {"reference_type": "sale"}):
        values = {
            "tenant_id": movement.tenant_id,
            "product_id": movement.product_id,
            "kind": "adjustment_in",
            "quantity": Decimal(1),
            "balance_after": Decimal(6),
            "reason": "x",
            "created_by": movement.created_by,
            **over,
        }
        with pytest.raises(DBAPIError) as excinfo:
            async with tenant_session(tenant_id=world.admin.tenant_id) as session:
                session.add(StockMovement(**values))
                await session.flush()
        assert isinstance(excinfo.value.orig, CheckViolation), over


async def test_table_rejects_a_second_initial_movement(
    api_client: httpx.AsyncClient, world: World
) -> None:
    """Defensa en profundidad del `409 initial_not_allowed`: el índice único parcial frena un
    segundo `initial` aunque se escriba sin pasar por el service."""
    movement = await _a_movement(api_client, world)
    assert movement.kind == "initial"
    with pytest.raises(DBAPIError) as excinfo:
        async with tenant_session(tenant_id=world.admin.tenant_id) as session:
            session.add(
                StockMovement(
                    tenant_id=movement.tenant_id,
                    product_id=movement.product_id,
                    kind="initial",
                    quantity=Decimal(1),
                    balance_after=Decimal(6),
                    created_by=movement.created_by,
                )
            )
            await session.flush()
    assert isinstance(excinfo.value.orig, UniqueViolation)
    assert INITIAL_STOCK_INDEX in str(excinfo.value.orig)
