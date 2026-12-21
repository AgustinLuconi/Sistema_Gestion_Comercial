import asyncio
from decimal import Decimal
from typing import Any
from uuid import UUID

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditLog
from app.core.errors import Conflict, NotFound
from app.core.uow import unit_of_work
from app.modules.catalog import service
from app.modules.catalog.models import Product
from tests.catalog.conftest import (
    CATEGORIES,
    FULL_KEYS,
    PRICE_FIELDS,
    PRODUCTS,
    SUPPLIERS,
    World,
    create_product,
    expected_price,
    new_category,
    new_product,
    new_supplier,
    product_body,
)
from tests.factories import Member, bearer

MISSING = "00000000-0000-0000-0000-000000000001"


async def test_create_stores_computed_price(api_client: httpx.AsyncClient, world: World) -> None:
    cid = await new_category(api_client, world.admin)
    sid = await new_supplier(api_client, world.admin)
    r = await create_product(
        api_client,
        world.admin,
        cid,
        supplier_id=sid,
        description="  Botella  ",
        cost="1234.5678",
        markup_pct="33.3333",
        iva_pct="10.5",
        ganancias_pct="1.25",
        iibb_pct="2.5",
        otros_pct="0.0001",
        min_stock="5",
        max_stock="100.5",
    )
    assert r.status_code == 201, r.text
    body = r.json()
    assert set(body) == FULL_KEYS
    assert body["cost"] == "1234.5678"
    assert body["iva_pct"] == "10.5000"
    assert body["sale_price"] == expected_price(body)
    assert body["stock_quantity"] == "0.000"
    assert body["min_stock"] == "5.000" and body["max_stock"] == "100.500"
    assert body["status"] == "active"
    assert body["description"] == "Botella"
    assert body["supplier_id"] == sid and body["category_id"] == cid

    got = await api_client.get(f"{PRODUCTS}/{body['id']}", headers=bearer(world.owner))
    assert got.status_code == 200
    assert got.json() == body


async def test_defaults(api_client: httpx.AsyncClient, world: World) -> None:
    cid = await new_category(api_client, world.admin)
    r = await api_client.post(
        PRODUCTS,
        json={"name": "Lápiz", "sku": "LAP-1", "category_id": cid, "cost": "10"},
        headers=bearer(world.admin),
    )
    assert r.status_code == 201, r.text
    body = r.json()
    for field in PRICE_FIELDS[1:]:
        assert body[field] == "0.0000", field
    assert body["sale_price"] == "10.0000"
    assert body["supplier_id"] is None and body["description"] is None
    assert body["min_stock"] is None and body["max_stock"] is None


@pytest.mark.parametrize("field", PRICE_FIELDS)
async def test_patch_price_field_recalculates_and_audits(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession, field: str
) -> None:
    h = bearer(world.admin)
    cid = await new_category(api_client, world.admin)
    before = await new_product(api_client, world.admin, cid)
    r = await api_client.patch(f"{PRODUCTS}/{before['id']}", json={field: "42.4242"}, headers=h)
    assert r.status_code == 200, r.text
    after = r.json()
    assert after[field] == "42.4242"
    assert after["sale_price"] == expected_price(after)
    assert after["sale_price"] != before["sale_price"]
    assert after["stock_quantity"] == before["stock_quantity"]

    logs = (
        await admin_db.scalars(select(AuditLog).where(AuditLog.action == "product.price_changed"))
    ).all()
    assert len(logs) == 1
    log = logs[0]
    assert log.entity == "product" and log.entity_id == before["id"]
    assert log.actor_user_id == world.admin.user_id
    assert log.data == {
        field: {"old": before[field], "new": "42.4242"},
        "sale_price": {"old": before["sale_price"], "new": after["sale_price"]},
    }


async def test_patch_without_price_change_keeps_price_and_skips_price_audit(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    cid = await new_category(api_client, world.admin)
    before = await new_product(api_client, world.admin, cid)
    r = await api_client.patch(
        f"{PRODUCTS}/{before['id']}",
        json={"name": "Otro nombre", "cost": "100.0000", "markup_pct": "35"},
        headers=h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["sale_price"] == before["sale_price"]
    assert r.json()["name"] == "Otro nombre"
    actions = (await admin_db.scalars(select(AuditLog.action).order_by(AuditLog.id))).all()
    assert actions == ["category.created", "product.created", "product.updated"]


async def test_patch_several_price_fields_at_once(
    api_client: httpx.AsyncClient, world: World
) -> None:
    cid = await new_category(api_client, world.admin)
    p = await new_product(api_client, world.admin, cid)
    r = await api_client.patch(
        f"{PRODUCTS}/{p['id']}",
        json={"cost": "0.0001", "iva_pct": "999.9999", "markup_pct": "999.9999"},
        headers=bearer(world.admin),
    )
    assert r.status_code == 200, r.text
    assert r.json()["sale_price"] == expected_price(r.json())


async def test_created_audit_has_no_values(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    cid = await new_category(api_client, world.admin)
    p = await new_product(api_client, world.admin, cid, cost="7777.1234")
    log = await admin_db.scalar(select(AuditLog).where(AuditLog.action == "product.created"))
    assert log is not None and log.entity_id == p["id"]
    assert "7777" not in str(log.data)


@pytest.mark.parametrize("field", ["stock_quantity", "sale_price", "id", "created_at", "foo"])
async def test_server_fields_are_rejected(
    api_client: httpx.AsyncClient, world: World, field: str
) -> None:
    h = bearer(world.admin)
    cid = await new_category(api_client, world.admin)
    value = "5" if field != "id" else MISSING
    r = await create_product(api_client, world.admin, cid, **{field: value})
    assert r.status_code == 422
    p = await new_product(api_client, world.admin, cid)
    r = await api_client.patch(f"{PRODUCTS}/{p['id']}", json={field: value}, headers=h)
    assert r.status_code == 422
    got = (await api_client.get(f"{PRODUCTS}/{p['id']}", headers=h)).json()
    assert got["stock_quantity"] == "0.000" and got["sale_price"] == p["sale_price"]


BAD_MONEY = [
    "NaN",
    "nan",
    "Infinity",
    "-Infinity",
    "1e400",
    "-1",
    "-0.0001",
    "0.00001",  # más decimales que la columna
    "12345678901",  # 11 dígitos enteros: NUMERIC(14,4) admite 10
    "abc",
    "",
    None,
]
BAD_PCT = ["NaN", "Infinity", "1e400", "-0.0001", "0.00001", "1000", "1000.0001", "12345", None]


@pytest.mark.parametrize("value", BAD_MONEY)
async def test_bad_cost_is_422(api_client: httpx.AsyncClient, world: World, value: Any) -> None:
    cid = await new_category(api_client, world.admin)
    r = await create_product(api_client, world.admin, cid, cost=value)
    assert r.status_code == 422, r.text
    p = await new_product(api_client, world.admin, cid)
    r = await api_client.patch(
        f"{PRODUCTS}/{p['id']}", json={"cost": value}, headers=bearer(world.admin)
    )
    assert r.status_code == 422, r.text


@pytest.mark.parametrize("field", PRICE_FIELDS[1:])
@pytest.mark.parametrize("value", BAD_PCT)
async def test_bad_percentage_is_422(
    api_client: httpx.AsyncClient, world: World, field: str, value: Any
) -> None:
    cid = await new_category(api_client, world.admin)
    r = await create_product(api_client, world.admin, cid, **{field: value})
    assert r.status_code == 422, r.text


@pytest.mark.parametrize("token", ["NaN", "Infinity", "-Infinity", "1e400", "-1e400"])
async def test_raw_json_non_finite_numbers_are_422(
    api_client: httpx.AsyncClient, world: World, token: str
) -> None:
    cid = await new_category(api_client, world.admin)
    for field in ("cost", "markup_pct", "min_stock"):
        raw = (
            f'{{"name": "X", "sku": "X-{field}", "category_id": "{cid}", '
            f'"cost": "1", "{field}": {token}}}'
        )
        r = await api_client.post(
            PRODUCTS,
            content=raw,
            headers={**bearer(world.admin), "Content-Type": "application/json"},
        )
        assert r.status_code == 422, (field, token, r.text)


async def test_negative_zero_is_stored_as_zero(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    cid = await new_category(api_client, world.admin)
    body = await new_product(
        api_client, world.admin, cid, cost="-0", markup_pct="-0.0", iva_pct=-0.0, min_stock="-0"
    )
    assert body["cost"] == "0.0000"
    assert body["markup_pct"] == "0.0000" and body["iva_pct"] == "0.0000"
    assert body["min_stock"] == "0.000"
    assert body["sale_price"] == "0.0000"
    row = await admin_db.scalar(select(Product))
    assert row is not None
    assert str(row.cost) == "0.0000" and not row.cost.is_signed()
    assert not row.markup_pct.is_signed() and not row.sale_price.is_signed()


async def test_json_numbers_are_accepted(api_client: httpx.AsyncClient, world: World) -> None:
    cid = await new_category(api_client, world.admin)
    body = await new_product(api_client, world.admin, cid, cost=19.99, markup_pct=30, iva_pct=21)
    assert body["cost"] == "19.9900"
    assert body["sale_price"] == expected_price(body)


async def test_price_overflow_is_422(api_client: httpx.AsyncClient, world: World) -> None:
    cid = await new_category(api_client, world.admin)
    r = await create_product(
        api_client, world.admin, cid, cost="9999999999.9999", markup_pct="999.9999"
    )
    assert r.status_code == 422
    assert r.json() == {"detail": "sale_price_out_of_range"}
    zero = {f: "0" for f in PRICE_FIELDS[1:]}
    p = await new_product(api_client, world.admin, cid, **{**zero, "cost": "9999999999.9999"})
    assert p["sale_price"] == expected_price(p)
    r = await api_client.patch(
        f"{PRODUCTS}/{p['id']}", json={"iva_pct": "999.9999"}, headers=bearer(world.admin)
    )
    assert r.status_code == 422
    assert r.json() == {"detail": "sale_price_out_of_range"}


@pytest.mark.parametrize(
    "over",
    [
        {"min_stock": "-1"},
        {"max_stock": "0.0001"},
        {"min_stock": "NaN"},
        {"max_stock": "100000000000"},  # 12 dígitos enteros: NUMERIC(14,3) admite 11
        {"name": ""},
        {"name": "a" * 201},
        {"sku": ""},
        {"sku": "  "},
        {"sku": "a" * 65},
        {"sku": "a\x00"},
        {"description": "a" * 2001},
        {"status": "deleted"},
        {"category_id": None},
        {"category_id": "no-uuid"},
        {"name": None},
    ],
)
async def test_invalid_fields_are_422(
    api_client: httpx.AsyncClient, world: World, over: dict[str, Any]
) -> None:
    cid = await new_category(api_client, world.admin)
    r = await create_product(api_client, world.admin, cid, **over)
    assert r.status_code == 422, r.text


async def test_missing_required_fields(api_client: httpx.AsyncClient, world: World) -> None:
    cid = await new_category(api_client, world.admin)
    h = bearer(world.admin)
    for missing in ("name", "sku", "category_id", "cost"):
        body = product_body(cid)
        del body[missing]
        assert (await api_client.post(PRODUCTS, json=body, headers=h)).status_code == 422


async def test_stock_range(api_client: httpx.AsyncClient, world: World) -> None:
    h = bearer(world.admin)
    cid = await new_category(api_client, world.admin)
    r = await create_product(api_client, world.admin, cid, min_stock="10", max_stock="5")
    assert r.status_code == 422
    assert r.json() == {"detail": "invalid_stock_range"}
    p = await new_product(api_client, world.admin, cid, min_stock="5", max_stock="10")
    # se valida el resultado de combinar lo enviado con lo guardado
    r = await api_client.patch(f"{PRODUCTS}/{p['id']}", json={"min_stock": "11"}, headers=h)
    assert r.status_code == 422
    assert r.json() == {"detail": "invalid_stock_range"}
    r = await api_client.patch(f"{PRODUCTS}/{p['id']}", json={"max_stock": None}, headers=h)
    assert r.status_code == 200 and r.json()["max_stock"] is None
    r = await api_client.patch(f"{PRODUCTS}/{p['id']}", json={"min_stock": "11"}, headers=h)
    assert r.status_code == 200 and r.json()["min_stock"] == "11.000"
    eq = await new_product(api_client, world.admin, cid, sku="EQ", min_stock="3", max_stock="3")
    assert eq["max_stock"] == "3.000"


async def test_patch_rejects_null_for_required_fields(
    api_client: httpx.AsyncClient, world: World
) -> None:
    h = bearer(world.admin)
    cid = await new_category(api_client, world.admin)
    p = await new_product(api_client, world.admin, cid)
    for field in ("name", "sku", "category_id", "status", *PRICE_FIELDS):
        r = await api_client.patch(f"{PRODUCTS}/{p['id']}", json={field: None}, headers=h)
        assert r.status_code == 422, field
    r = await api_client.patch(
        f"{PRODUCTS}/{p['id']}", json={"description": None, "supplier_id": None}, headers=h
    )
    assert r.status_code == 200


async def _deleted_category(client: httpx.AsyncClient, member: Member) -> str:
    cid = await new_category(client, member, "Borrada")
    r = await client.delete(f"{CATEGORIES}/{cid}", headers=bearer(member))
    assert r.status_code == 204
    return cid


async def _deleted_supplier(client: httpx.AsyncClient, member: Member) -> str:
    sid = await new_supplier(client, member, "Borrado")
    assert (await client.delete(f"{SUPPLIERS}/{sid}", headers=bearer(member))).status_code == 204
    return sid


async def test_missing_or_deleted_references_are_422(
    api_client: httpx.AsyncClient, world: World
) -> None:
    h = bearer(world.admin)
    cid = await new_category(api_client, world.admin)
    p = await new_product(api_client, world.admin, cid)
    foreign_cat = await new_category(api_client, world.other_owner, "Ajena")
    foreign_sup = await new_supplier(api_client, world.other_owner, "Ajeno")
    deleted_cat = await _deleted_category(api_client, world.admin)
    deleted_sup = await _deleted_supplier(api_client, world.admin)

    for bad in (MISSING, foreign_cat, deleted_cat):
        r = await create_product(api_client, world.admin, bad, sku=f"S-{bad[:4]}")
        assert r.status_code == 422 and r.json() == {"detail": "category_not_found"}
        r = await api_client.patch(f"{PRODUCTS}/{p['id']}", json={"category_id": bad}, headers=h)
        assert r.status_code == 422 and r.json() == {"detail": "category_not_found"}
    for bad in (MISSING, foreign_sup, deleted_sup):
        r = await create_product(api_client, world.admin, cid, sku="S-2", supplier_id=bad)
        assert r.status_code == 422 and r.json() == {"detail": "supplier_not_found"}
        r = await api_client.patch(f"{PRODUCTS}/{p['id']}", json={"supplier_id": bad}, headers=h)
        assert r.status_code == 422 and r.json() == {"detail": "supplier_not_found"}


async def test_sku_unique_per_tenant_ignoring_case_and_reusable(
    api_client: httpx.AsyncClient, world: World
) -> None:
    h = bearer(world.admin)
    cid = await new_category(api_client, world.admin)
    first = await new_product(api_client, world.admin, cid, sku="ABC-1")
    for sku in ("ABC-1", "abc-1", " ABC-1 "):
        r = await create_product(api_client, world.owner, cid, sku=sku, name="Otro")
        assert r.status_code == 409, sku
        assert r.json() == {"detail": "sku_taken"}
    other_cat = await new_category(api_client, world.other_owner)
    await new_product(api_client, world.other_owner, other_cat, sku="ABC-1")

    second = await new_product(api_client, world.admin, cid, sku="XYZ")
    r = await api_client.patch(f"{PRODUCTS}/{second['id']}", json={"sku": "abc-1"}, headers=h)
    assert r.status_code == 409 and r.json() == {"detail": "sku_taken"}

    assert (await api_client.delete(f"{PRODUCTS}/{first['id']}", headers=h)).status_code == 204
    await new_product(api_client, world.admin, cid, sku="ABC-1")


async def test_concurrent_creates_with_same_sku(
    api_client: httpx.AsyncClient, world: World
) -> None:
    cid = await new_category(api_client, world.admin)
    responses = await asyncio.gather(
        *(
            create_product(api_client, world.admin, cid, sku="CARRERA", name=f"P{i}")
            for i in range(8)
        )
    )
    codes = sorted(r.status_code for r in responses)
    assert codes == [201] + [409] * 7, [r.text for r in responses]
    for r in responses:
        if r.status_code == 409:
            assert r.json() == {"detail": "sku_taken"}


async def test_roles(api_client: httpx.AsyncClient, world: World) -> None:
    cid = await new_category(api_client, world.admin)
    p = await new_product(api_client, world.admin, cid)
    for member, can_write in [(world.owner, True), (world.admin, True), (world.cashier, False)]:
        h = bearer(member)
        assert (await api_client.get(PRODUCTS, headers=h)).status_code == 200
        assert (await api_client.get(f"{PRODUCTS}/{p['id']}", headers=h)).status_code == 200
        codes = [
            (await create_product(api_client, member, cid, sku=f"R-{member.role}")).status_code,
            (
                await api_client.patch(f"{PRODUCTS}/{p['id']}", json={"name": "N"}, headers=h)
            ).status_code,
        ]
        assert codes == ([201, 200] if can_write else [403, 403]), member.role
    hc = bearer(world.cashier)
    assert (await api_client.delete(f"{PRODUCTS}/{p['id']}", headers=hc)).status_code == 403
    assert (await api_client.get(PRODUCTS)).status_code == 401
    assert (await api_client.get(f"{PRODUCTS}/{p['id']}")).status_code == 401


async def test_not_found_and_other_tenant(api_client: httpx.AsyncClient, world: World) -> None:
    h = bearer(world.admin)
    for r in [
        await api_client.get(f"{PRODUCTS}/{MISSING}", headers=h),
        await api_client.patch(f"{PRODUCTS}/{MISSING}", json={"name": "x"}, headers=h),
        await api_client.delete(f"{PRODUCTS}/{MISSING}", headers=h),
        await api_client.get(f"{PRODUCTS}/{MISSING}", headers=bearer(world.cashier)),
    ]:
        assert r.status_code == 404
        assert r.json() == {"detail": "product_not_found"}
    cid = await new_category(api_client, world.admin)
    p = await new_product(api_client, world.admin, cid)
    ho = bearer(world.other_owner)
    assert (await api_client.get(f"{PRODUCTS}/{p['id']}", headers=ho)).status_code == 404
    r = await api_client.patch(f"{PRODUCTS}/{p['id']}", json={"name": "x"}, headers=ho)
    assert r.status_code == 404
    assert (await api_client.delete(f"{PRODUCTS}/{p['id']}", headers=ho)).status_code == 404
    assert (await api_client.get(PRODUCTS, headers=ho)).json()["total"] == 0


async def test_delete_is_soft_hidden_and_audited(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    cid = await new_category(api_client, world.admin)
    p = await new_product(api_client, world.admin, cid, name="Borrable", sku="BOR-1")
    assert (await api_client.delete(f"{PRODUCTS}/{p['id']}", headers=h)).status_code == 204
    assert (await api_client.get(f"{PRODUCTS}/{p['id']}", headers=h)).status_code == 404
    r = await api_client.patch(f"{PRODUCTS}/{p['id']}", json={"name": "x"}, headers=h)
    assert r.status_code == 404
    assert (await api_client.delete(f"{PRODUCTS}/{p['id']}", headers=h)).status_code == 404
    for params in ({}, {"q": "Borrable"}, {"q": "BOR-1"}, {"status": "active"}):
        assert (await api_client.get(PRODUCTS, params=params, headers=h)).json()["total"] == 0

    row = await admin_db.scalar(select(Product))
    assert row is not None and row.deleted_at is not None
    log = await admin_db.scalar(select(AuditLog).where(AuditLog.action == "product.deleted"))
    assert log is not None and log.entity_id == p["id"]
    assert log.data == {"sku": "BOR-1", "name": "Borrable"}

    # no admite movimientos de stock
    with pytest.raises(NotFound) as exc:
        async with unit_of_work(tenant_id=world.admin.tenant_id, user_id=world.admin.user_id) as u:
            await service.apply_stock_delta(u, row.id, Decimal("1"))
    assert exc.value.code == "product_not_found"
    with pytest.raises(NotFound):
        async with unit_of_work(tenant_id=world.admin.tenant_id, user_id=world.admin.user_id) as u:
            await service.get_product_for_update(u, row.id)


async def test_inactive_product_is_listed_and_editable(
    api_client: httpx.AsyncClient, world: World
) -> None:
    h = bearer(world.admin)
    cid = await new_category(api_client, world.admin)
    active = await new_product(api_client, world.admin, cid, sku="A")
    inactive = await new_product(api_client, world.admin, cid, sku="I", status="inactive")

    async def ids(**params: object) -> list[str]:
        r = await api_client.get(PRODUCTS, params=params, headers=h)  # type: ignore[arg-type]
        assert r.status_code == 200
        return sorted(i["id"] for i in r.json()["items"])

    assert await ids() == sorted([active["id"], inactive["id"]])
    assert await ids(status="inactive") == [inactive["id"]]
    assert await ids(status="active") == [active["id"]]
    r = await api_client.patch(f"{PRODUCTS}/{inactive['id']}", json={"status": "active"}, headers=h)
    assert r.status_code == 200 and r.json()["status"] == "active"


async def test_apply_stock_delta(api_client: httpx.AsyncClient, world: World) -> None:
    cid = await new_category(api_client, world.admin)
    p = await new_product(api_client, world.admin, cid)
    inactive = await new_product(api_client, world.admin, cid, sku="IN", status="inactive")
    t, u = world.admin.tenant_id, world.admin.user_id

    async with unit_of_work(tenant_id=t, user_id=u) as uow:
        assert await service.apply_stock_delta(uow, UUID(p["id"]), Decimal("10.5")) == Decimal(
            "10.500"
        )
        assert await service.apply_stock_delta(uow, UUID(p["id"]), Decimal("-0.5")) == Decimal(
            "10.000"
        )
        await uow.commit()
    got = await api_client.get(f"{PRODUCTS}/{p['id']}", headers=bearer(world.admin))
    assert got.json()["stock_quantity"] == "10.000"

    with pytest.raises(Conflict) as exc:
        async with unit_of_work(tenant_id=t, user_id=u) as uow:
            await service.apply_stock_delta(uow, UUID(p["id"]), Decimal("-10.001"))
    assert exc.value.code == "insufficient_stock"
    with pytest.raises(Conflict) as exc:
        async with unit_of_work(tenant_id=t, user_id=u) as uow:
            await service.apply_stock_delta(uow, UUID(inactive["id"]), Decimal("1"))
    assert exc.value.code == "product_not_available"
    # otro comercio no lo encuentra
    with pytest.raises(NotFound):
        async with unit_of_work(
            tenant_id=world.other_owner.tenant_id, user_id=world.other_owner.user_id
        ) as uow:
            await service.apply_stock_delta(uow, UUID(p["id"]), Decimal("1"))
    async with unit_of_work(tenant_id=t, user_id=u) as uow:
        locked = await service.get_product_for_update(uow, UUID(p["id"]))
        assert locked.stock_quantity == Decimal("10.000")


async def test_supplier_with_products_cannot_be_deleted(
    api_client: httpx.AsyncClient, world: World
) -> None:
    h = bearer(world.admin)
    cid = await new_category(api_client, world.admin)
    sid = await new_supplier(api_client, world.admin)
    p = await new_product(api_client, world.admin, cid, supplier_id=sid, status="inactive")
    r = await api_client.delete(f"{SUPPLIERS}/{sid}", headers=h)
    assert r.status_code == 409
    assert r.json() == {"detail": "supplier_in_use"}
    assert (await api_client.get(f"{SUPPLIERS}/{sid}", headers=h)).status_code == 200
    # al quitar la referencia (o borrar el producto) se puede borrar
    r = await api_client.patch(f"{PRODUCTS}/{p['id']}", json={"supplier_id": None}, headers=h)
    assert r.status_code == 200
    assert (await api_client.delete(f"{SUPPLIERS}/{sid}", headers=h)).status_code == 204

    sid2 = await new_supplier(api_client, world.admin, "Otro")
    p2 = await new_product(api_client, world.admin, cid, sku="P2", supplier_id=sid2)
    assert (await api_client.delete(f"{PRODUCTS}/{p2['id']}", headers=h)).status_code == 204
    assert (await api_client.delete(f"{SUPPLIERS}/{sid2}", headers=h)).status_code == 204
    missing = await api_client.delete(f"{SUPPLIERS}/{MISSING}", headers=h)
    assert missing.status_code == 404 and missing.json() == {"detail": "supplier_not_found"}


async def _seed_listing(client: httpx.AsyncClient, world: World) -> dict[str, Any]:
    """Productos en cada nivel de stock, dos categorías, un proveedor, uno inactivo."""
    cat_a = await new_category(client, world.admin, "A")
    cat_b = await new_category(client, world.admin, "B")
    sup = await new_supplier(client, world.admin)
    specs = [
        # nombre, sku, categoría, saldo, min_stock, estado, costo
        ("Agua 100%", "AGU-1", cat_a, "0", "5", "active", "10"),
        ("Birome_azul", "BIR-1", cat_a, "3", "5", "active", "20"),
        ("Cuaderno", "CUA-1", cat_b, "5", "5", "inactive", "30"),
        ("Detergente", "DET-1", cat_b, "6", "5", "active", "5"),
        ("Esponja", "ESP-1", cat_b, "8", None, "active", "40"),
        ("Fósforos", "FOS-1", cat_a, "0", None, "active", "1"),
    ]
    ids: dict[str, str] = {}
    t, u = world.admin.tenant_id, world.admin.user_id
    for name, sku, cat, qty, min_stock, status, cost in specs:
        over: dict[str, Any] = {"name": name, "sku": sku, "status": status, "cost": cost}
        if min_stock is not None:
            over["min_stock"] = min_stock
        if sku == "DET-1":
            over["supplier_id"] = sup
        body = await new_product(client, world.admin, cat, **{**over, "status": "active"})
        ids[sku] = body["id"]
        if qty != "0":
            async with unit_of_work(tenant_id=t, user_id=u) as uow:
                await service.apply_stock_delta(uow, UUID(body["id"]), Decimal(qty))
                await uow.commit()
        if status != "active":
            r = await client.patch(
                f"{PRODUCTS}/{body['id']}", json={"status": status}, headers=bearer(world.admin)
            )
            assert r.status_code == 200
    return {"ids": ids, "cat_a": cat_a, "cat_b": cat_b, "sup": sup}


async def test_filters_and_totals(api_client: httpx.AsyncClient, world: World) -> None:
    seed = await _seed_listing(api_client, world)
    h = bearer(world.admin)

    async def skus(**params: object) -> list[str]:
        r = await api_client.get(PRODUCTS, params=params, headers=h)  # type: ignore[arg-type]
        assert r.status_code == 200, r.text
        body = r.json()
        # `total` cuenta las filas del filtro, no todas las del comercio
        assert body["total"] == len(body["items"]), params
        return [i["sku"] for i in body["items"]]

    assert await skus() == ["AGU-1", "BIR-1", "CUA-1", "DET-1", "ESP-1", "FOS-1"]
    assert await skus(stock_level="sin_stock") == ["AGU-1", "FOS-1"]
    # bajo: 0 < saldo <= min_stock (sin min_stock no es "bajo")
    assert await skus(stock_level="bajo") == ["BIR-1", "CUA-1"]
    assert await skus(stock_level="en_stock") == ["DET-1", "ESP-1"]
    assert await skus(category_id=seed["cat_a"]) == ["AGU-1", "BIR-1", "FOS-1"]
    assert await skus(status="inactive") == ["CUA-1"]
    assert await skus(supplier_id=seed["sup"]) == ["DET-1"]
    assert await skus(q="%") == ["AGU-1"]
    assert await skus(q="_") == ["BIR-1"]
    assert await skus(q="det") == ["DET-1"]  # nombre
    assert await skus(q="esp-") == ["ESP-1"]  # SKU
    assert await skus(q="\\") == []
    assert await skus(category_id=seed["cat_b"], stock_level="en_stock", status="active") == [
        "DET-1",
        "ESP-1",
    ]
    assert await skus(category_id=MISSING) == []
    assert await skus(q="40") == []  # el costo no se busca

    r = await api_client.get(PRODUCTS, params={"page_size": 2, "page": 3}, headers=h)
    assert r.json()["total"] == 6
    assert [i["sku"] for i in r.json()["items"]] == ["ESP-1", "FOS-1"]


async def test_sorting(api_client: httpx.AsyncClient, world: World) -> None:
    await _seed_listing(api_client, world)
    h = bearer(world.admin)

    async def skus(sort: str) -> list[str]:
        r = await api_client.get(PRODUCTS, params={"sort": sort}, headers=h)
        assert r.status_code == 200, r.text
        return [i["sku"] for i in r.json()["items"]]

    assert await skus("-name") == ["FOS-1", "ESP-1", "DET-1", "CUA-1", "BIR-1", "AGU-1"]
    assert await skus("sku") == ["AGU-1", "BIR-1", "CUA-1", "DET-1", "ESP-1", "FOS-1"]
    assert await skus("cost") == ["FOS-1", "DET-1", "AGU-1", "BIR-1", "CUA-1", "ESP-1"]
    assert await skus("-sale_price") == ["ESP-1", "CUA-1", "BIR-1", "AGU-1", "DET-1", "FOS-1"]
    assert (await skus("stock_quantity"))[-1] == "ESP-1"
    assert len(await skus("-markup_pct")) == 6  # empate: desempata por id
    assert len(await skus("created_at")) == 6
    for bad in ("id", "iva_pct", "supplier_id", "name;drop"):
        r = await api_client.get(PRODUCTS, params={"sort": bad}, headers=h)
        assert r.status_code == 422, bad


async def test_hostile_query_params(api_client: httpx.AsyncClient, world: World) -> None:
    h = bearer(world.admin)
    for params, expected in [
        ({"page_size": 0}, 422),
        ({"page_size": 100000}, 422),
        ({"page": 0}, 422),
        ({"q": "x" * 10_000}, 422),
        ({"q": "\x00"}, 422),
        ({"q": "%"}, 200),
        ({"stock_level": "mucho"}, 422),
        ({"category_id": "x"}, 422),
        ({"supplier_id": "x"}, 422),
    ]:
        r = await api_client.get(PRODUCTS, params=params, headers=h)  # type: ignore[arg-type]
        assert r.status_code == expected, (params, r.text)


async def test_concurrent_delete_and_reference_never_leave_dangling_products(
    api_client: httpx.AsyncClient, world: World
) -> None:
    """Borrar un proveedor o una categoría mientras se da de alta un producto que lo usa: o
    gana el borrado (el alta da 422) o gana el alta (el borrado da 409), nunca ambos."""
    h = bearer(world.admin)
    base = await new_category(api_client, world.admin, "Base")
    for i in range(4):
        sid = await new_supplier(api_client, world.admin, f"S{i}")
        deleted, created = await asyncio.gather(
            api_client.delete(f"{SUPPLIERS}/{sid}", headers=h),
            create_product(api_client, world.admin, base, sku=f"S{i}", supplier_id=sid),
        )
        assert (deleted.status_code, created.status_code) in {(204, 422), (409, 201)}

        cid = await new_category(api_client, world.admin, f"C{i}")
        deleted, created = await asyncio.gather(
            api_client.delete(f"{CATEGORIES}/{cid}", headers=h),
            create_product(api_client, world.admin, cid, sku=f"C{i}"),
        )
        assert (deleted.status_code, created.status_code) in {(204, 422), (409, 201)}
