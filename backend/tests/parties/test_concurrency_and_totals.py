"""Altas simultáneas con el mismo documento y `total` de los listados con filtros."""

import asyncio

import httpx
import pytest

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
