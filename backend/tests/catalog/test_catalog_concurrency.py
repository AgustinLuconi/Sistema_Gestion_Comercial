"""Ediciones simultáneas: el PATCH bloquea la fila (`FOR UPDATE`) antes de leerla.

Sin el bloqueo, cada PATCH calcula desde una instantánea vieja y el ORM escribe solo lo que
cambió: el precio guardado deja de coincidir con la fórmula, la auditoría registra un `old`
equivocado y un PATCH que compite con un DELETE edita la fila ya borrada. Cada test repite la
carrera varias veces para reproducirla de forma fiable.
"""

import asyncio
from decimal import Decimal

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditLog
from app.modules.catalog.pricing import compute_sale_price
from tests.catalog.conftest import (
    CATEGORIES,
    PRICE_FIELDS,
    PRODUCTS,
    World,
    new_category,
    new_product,
)
from tests.factories import bearer

ROUNDS = 8


async def _audit(db: AsyncSession, entity_id: str) -> list[AuditLog]:
    db.expire_all()
    rows = await db.scalars(
        select(AuditLog).where(AuditLog.entity_id == entity_id).order_by(AuditLog.id)
    )
    return list(rows.all())


async def test_concurrent_price_patches_keep_stored_price_consistent(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    cid = await new_category(api_client, world.admin)
    for i in range(ROUNDS):
        p = await new_product(api_client, world.admin, cid, sku=f"P{i}", cost="100")
        url = f"{PRODUCTS}/{p['id']}"
        a, b = await asyncio.gather(
            api_client.patch(url, json={"cost": "200"}, headers=h),
            api_client.patch(url, json={"markup_pct": "50"}, headers=h),
        )
        assert (a.status_code, b.status_code) == (200, 200)
        final = (await api_client.get(url, headers=h)).json()
        assert (final["cost"], final["markup_pct"]) == ("200.0000", "50.0000")
        expected = compute_sale_price(*(Decimal(final[f]) for f in PRICE_FIELDS))
        assert final["sale_price"] == str(expected), (i, final)

        # la auditoría encadena: el `old` del segundo cambio es el `new` del primero
        first, second = [
            log.data["sale_price"]
            for log in await _audit(admin_db, p["id"])
            if log.action == "product.price_changed"
        ]
        assert second["old"] == first["new"], i


async def test_patch_racing_delete_never_edits_a_deleted_product(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    cid = await new_category(api_client, world.admin)
    for i in range(ROUNDS):
        p = await new_product(api_client, world.admin, cid, sku=f"D{i}")
        url = f"{PRODUCTS}/{p['id']}"
        deleted, patched = await asyncio.gather(
            api_client.delete(url, headers=h),
            api_client.patch(url, json={"cost": "300"}, headers=h),
        )
        assert deleted.status_code == 204
        assert patched.status_code in (200, 404)
        if patched.status_code == 200:
            # válido solo si el PATCH se aplicó antes del borrado
            actions = [log.action for log in await _audit(admin_db, p["id"])]
            assert actions == ["product.created", "product.price_changed", "product.deleted"], i


async def test_concurrent_category_renames_audit_a_consistent_chain(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    for i in range(ROUNDS):
        cid = await new_category(api_client, world.admin, f"Original {i}")
        url = f"{CATEGORIES}/{cid}"
        a, b = await asyncio.gather(
            api_client.patch(url, json={"name": f"A {i}"}, headers=h),
            api_client.patch(url, json={"name": f"B {i}"}, headers=h),
        )
        assert (a.status_code, b.status_code) == (200, 200)
        first, second = [
            log.data["name"]
            for log in await _audit(admin_db, cid)
            if log.action == "category.updated"
        ]
        assert first["old"] == f"Original {i}"
        assert second["old"] == first["new"], i


async def test_category_patch_racing_delete_never_edits_a_deleted_category(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    for i in range(ROUNDS):
        cid = await new_category(api_client, world.admin, f"Cat {i}")
        url = f"{CATEGORIES}/{cid}"
        deleted, patched = await asyncio.gather(
            api_client.delete(url, headers=h),
            api_client.patch(url, json={"name": f"Nueva {i}"}, headers=h),
        )
        assert deleted.status_code == 204
        assert patched.status_code in (200, 404)
        if patched.status_code == 200:
            actions = [log.action for log in await _audit(admin_db, cid)]
            assert actions == ["category.created", "category.updated", "category.deleted"], i


async def test_concurrent_product_and_category_deletes_delete_once(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    for i in range(ROUNDS):
        cid = await new_category(api_client, world.admin, f"Z{i}")
        p = await new_product(api_client, world.admin, cid, sku=f"Z{i}")
        for url, rid, entity in (
            (f"{PRODUCTS}/{p['id']}", p["id"], "product"),
            (f"{CATEGORIES}/{cid}", cid, "category"),
        ):
            codes = sorted(
                r.status_code
                for r in await asyncio.gather(
                    *(api_client.delete(url, headers=h) for _ in range(3))
                )
            )
            assert codes == [204, 404, 404], (entity, i)
            actions = [log.action for log in await _audit(admin_db, rid)]
            assert actions.count(f"{entity}.deleted") == 1
