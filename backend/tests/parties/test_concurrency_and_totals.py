"""Altas simultáneas con el mismo documento y `total` de los listados con filtros."""

import asyncio

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditLog
from tests.factories import bearer
from tests.parties.conftest import World

SUPPLIERS = "/api/v1/suppliers"
CUSTOMERS = "/api/v1/customers"
VALID_CUIT = "20123456786"


@pytest.mark.parametrize(
    ("url", "body", "code"),
    [
        (SUPPLIERS, {"tax_id": VALID_CUIT}, "supplier_tax_id_taken"),
        (CUSTOMERS, {"doc_type": "dni", "doc_number": "12345678"}, "customer_document_taken"),
        (CUSTOMERS, {"doc_type": "cuit", "doc_number": VALID_CUIT}, "customer_document_taken"),
    ],
)
async def test_concurrent_creates_with_same_document(
    api_client: httpx.AsyncClient, world: World, url: str, body: dict[str, str], code: str
) -> None:
    h = bearer(world.admin)
    responses = await asyncio.gather(
        *(api_client.post(url, json={"name": f"N{i}", **body}, headers=h) for i in range(8))
    )
    codes = sorted(r.status_code for r in responses)
    assert codes == [201] + [409] * 7, [r.text for r in responses]
    for r in responses:
        if r.status_code == 409:
            assert r.json() == {"detail": code}
    listed = await api_client.get(url, headers=h)
    assert listed.json()["total"] == 1


async def _listing(
    client: httpx.AsyncClient, url: str, headers: dict[str, str], params: dict[str, str]
) -> tuple[int, int]:
    r = await client.get(url, params=params, headers=headers)
    assert r.status_code == 200, r.text
    body = r.json()
    return body["total"], len(body["items"])


async def test_supplier_total_respects_filters(api_client: httpx.AsyncClient, world: World) -> None:
    h = bearer(world.admin)
    for name, category, status in [
        ("Alfa", "Bebidas", "active"),
        ("Beta", "Bebidas", "inactive"),
        ("Gamma", "Limpieza", "active"),
        ("Delta", "Limpieza", "active"),
        ("Alfalfa", "Almacén", "active"),
    ]:
        r = await api_client.post(
            SUPPLIERS, json={"name": name, "category": category, "status": status}, headers=h
        )
        assert r.status_code == 201
    for params, expected in [
        ({}, 5),
        ({"q": "alfa"}, 2),
        ({"status": "inactive"}, 1),
        ({"category": "Limpieza"}, 2),
        ({"category": "Bebidas", "status": "active"}, 1),
        ({"q": "zzz"}, 0),
    ]:
        assert await _listing(api_client, SUPPLIERS, h, params) == (expected, expected), params


async def test_customer_total_respects_filters(api_client: httpx.AsyncClient, world: World) -> None:
    h = bearer(world.admin)
    for name, category, iva, status in [
        ("Ana", "VIP", "monotributo", "active"),
        ("Andrés", "Regular", "consumidor_final", "active"),
        ("Bruno", "VIP", "exento", "inactive"),
        ("Carla", "Nuevo", "monotributo", "active"),
        ("Dario", "Premium", "consumidor_final", "active"),
    ]:
        r = await api_client.post(
            CUSTOMERS,
            json={"name": name, "category": category, "iva_condition": iva, "status": status},
            headers=h,
        )
        assert r.status_code == 201, r.text
    for params, expected in [
        ({}, 5),
        ({"q": "an"}, 2),
        ({"status": "inactive"}, 1),
        ({"category": "VIP"}, 2),
        ({"iva_condition": "monotributo"}, 2),
        ({"iva_condition": "consumidor_final", "category": "Premium"}, 1),
        ({"q": "zzz"}, 0),
    ]:
        assert await _listing(api_client, CUSTOMERS, h, params) == (expected, expected), params


# --- Ediciones simultáneas: el PATCH bloquea la fila antes de leerla ----------------------------

ROUNDS = 8
OTHER_CUIT = "20000000060"


async def _actions(db: AsyncSession, entity_id: str) -> list[AuditLog]:
    db.expire_all()
    rows = await db.scalars(
        select(AuditLog).where(AuditLog.entity_id == entity_id).order_by(AuditLog.id)
    )
    return list(rows.all())


async def test_concurrent_supplier_patches_audit_a_consistent_chain(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    for i in range(ROUNDS):
        r = await api_client.post(SUPPLIERS, json={"name": f"S{i}"}, headers=h)
        sid = r.json()["id"]
        url = f"{SUPPLIERS}/{sid}"
        a, b = await asyncio.gather(
            api_client.patch(url, json={"payment_terms": f"A {i}"}, headers=h),
            api_client.patch(url, json={"payment_terms": f"B {i}"}, headers=h),
        )
        assert (a.status_code, b.status_code) == (200, 200)
        first, second = [
            log.data["diff"]["payment_terms"]
            for log in await _actions(admin_db, sid)
            if log.action == "supplier.updated"
        ]
        assert first["old"] is None
        assert second["old"] == first["new"], i


async def test_customer_document_rule_holds_under_concurrent_patches(
    api_client: httpx.AsyncClient, world: World
) -> None:
    """Responsable inscripto exige CUIT: un PATCH pasa a RI y otro cambia el documento a DNI.
    Cada uno es válido sobre la fila vieja; juntos no. Con el bloqueo, el segundo ve al primero.
    """
    h = bearer(world.admin)
    for i in range(ROUNDS):
        r = await api_client.post(
            CUSTOMERS,
            json={"name": f"C{i}", "doc_type": "cuit", "doc_number": VALID_CUIT},
            headers=h,
        )
        cid = r.json()["id"]
        url = f"{CUSTOMERS}/{cid}"
        a, b = await asyncio.gather(
            api_client.patch(url, json={"iva_condition": "responsable_inscripto"}, headers=h),
            api_client.patch(url, json={"doc_type": "dni", "doc_number": "12345678"}, headers=h),
        )
        assert sorted([a.status_code, b.status_code]) == [200, 422], i
        final = (await api_client.get(url, headers=h)).json()
        if final["iva_condition"] == "responsable_inscripto":
            assert final["doc_type"] == "cuit", (i, final)
        # limpia el documento para la próxima vuelta (único por comercio)
        assert (await api_client.delete(url, headers=h)).status_code == 204


async def test_patch_racing_delete_never_edits_a_deleted_party(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    for i in range(ROUNDS):
        for url, entity in ((SUPPLIERS, "supplier"), (CUSTOMERS, "customer")):
            rid = (await api_client.post(url, json={"name": f"X{i}"}, headers=h)).json()["id"]
            deleted, patched = await asyncio.gather(
                api_client.delete(f"{url}/{rid}", headers=h),
                api_client.patch(f"{url}/{rid}", json={"status": "inactive"}, headers=h),
            )
            assert deleted.status_code == 204
            assert patched.status_code in (200, 404)
            if patched.status_code == 200:
                actions = [log.action for log in await _actions(admin_db, rid)]
                assert actions == [f"{entity}.created", f"{entity}.updated", f"{entity}.deleted"]


async def test_concurrent_deletes_delete_once(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    for i in range(ROUNDS):
        for url, entity in ((SUPPLIERS, "supplier"), (CUSTOMERS, "customer")):
            rid = (await api_client.post(url, json={"name": f"Y{i}"}, headers=h)).json()["id"]
            codes = sorted(
                r.status_code
                for r in await asyncio.gather(
                    *(api_client.delete(f"{url}/{rid}", headers=h) for _ in range(3))
                )
            )
            assert codes == [204, 404, 404], (entity, i)
            actions = [log.action for log in await _actions(admin_db, rid)]
            assert actions.count(f"{entity}.deleted") == 1
