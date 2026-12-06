import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditLog
from app.modules.parties.models import Customer
from tests.factories import bearer
from tests.parties.conftest import World

URL = "/api/v1/customers"
VALID_CUIT = "20123456786"
OTHER_CUIT = "20000000060"


def _body(**over: object) -> dict[str, object]:
    return {"name": "María Pérez", **over}


async def _create(client: httpx.AsyncClient, member: object, **over: object) -> httpx.Response:
    return await client.post(URL, json=_body(**over), headers=bearer(member))  # type: ignore[arg-type]


async def test_create_get_update_list(api_client: httpx.AsyncClient, world: World) -> None:
    h = bearer(world.admin)
    created = await api_client.post(
        URL,
        json=_body(
            email="maria@example.com",
            phone="11-4444-5555",
            address="Calle 2 123",
            city="Rosario",
            postal_code="2000",
            doc_type="cuit",
            doc_number="20-12345678-6",
            iva_condition="responsable_inscripto",
            category="VIP",
            credit_limit="1500.50",
            payment_terms="contado",
            notes="n",
        ),
        headers=h,
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["doc_number"] == VALID_CUIT
    assert body["credit_limit"] == "1500.50"
    assert body["status"] == "active"
    cid = body["id"]

    got = await api_client.get(f"{URL}/{cid}", headers=h)
    assert got.json() == body

    patched = await api_client.patch(
        f"{URL}/{cid}", json={"city": "Córdoba", "credit_limit": "10"}, headers=h
    )
    assert patched.status_code == 200
    assert patched.json()["city"] == "Córdoba"
    assert patched.json()["credit_limit"] == "10.00"
    assert patched.json()["doc_number"] == VALID_CUIT
    assert patched.json()["email"] == "maria@example.com"

    listed = await api_client.get(URL, headers=h)
    assert listed.json()["total"] == 1
    assert [i["id"] for i in listed.json()["items"]] == [cid]


async def test_defaults(api_client: httpx.AsyncClient, world: World) -> None:
    body = (await _create(api_client, world.admin)).json()
    assert body["iva_condition"] == "consumidor_final"
    assert body["category"] == "Nuevo"
    assert body["credit_limit"] == "0.00"
    assert body["doc_type"] is None and body["doc_number"] is None


async def test_roles(api_client: httpx.AsyncClient, world: World) -> None:
    cid = (await _create(api_client, world.admin)).json()["id"]
    hc = bearer(world.cashier)
    assert (await api_client.get(URL, headers=hc)).status_code == 200
    assert (await api_client.get(f"{URL}/{cid}", headers=hc)).status_code == 200
    assert (await api_client.post(URL, json=_body(name="X"), headers=hc)).status_code == 403
    assert (
        await api_client.patch(f"{URL}/{cid}", json={"notes": "x"}, headers=hc)
    ).status_code == 403
    assert (await api_client.delete(f"{URL}/{cid}", headers=hc)).status_code == 403
    for member in (world.admin, world.owner):
        h = bearer(member)
        assert (await api_client.get(URL, headers=h)).status_code == 200
        assert (await api_client.post(URL, json=_body(name="Y"), headers=h)).status_code == 201
        assert (
            await api_client.patch(f"{URL}/{cid}", json={"notes": "x"}, headers=h)
        ).status_code == 200
    assert (await api_client.delete(f"{URL}/{cid}", headers=bearer(world.owner))).status_code == 204
    assert (await api_client.get(URL)).status_code == 401


async def test_duplicate_document_conflicts_within_tenant_only(
    api_client: httpx.AsyncClient, world: World
) -> None:
    doc = {"doc_type": "dni", "doc_number": "12345678"}
    first = await _create(api_client, world.admin, **doc)
    assert first.status_code == 201
    dup = await _create(api_client, world.owner, name="Otro", **doc)
    assert dup.status_code == 409
    assert dup.json() == {"detail": "customer_document_taken"}
    # mismo número con otro tipo de documento no choca
    other_type = await _create(api_client, world.admin, doc_type="cuil", doc_number=VALID_CUIT)
    assert other_type.status_code == 201
    assert (await _create(api_client, world.other_owner, **doc)).status_code == 201

    assert (
        await api_client.delete(f"{URL}/{first.json()['id']}", headers=bearer(world.admin))
    ).status_code == 204
    assert (await _create(api_client, world.admin, **doc)).status_code == 201


async def test_update_to_taken_document_conflicts(
    api_client: httpx.AsyncClient, world: World
) -> None:
    await _create(api_client, world.admin, doc_type="dni", doc_number="12345678")
    second = (await _create(api_client, world.admin, name="B")).json()
    r = await api_client.patch(
        f"{URL}/{second['id']}",
        json={"doc_type": "dni", "doc_number": "12.345.678".replace(".", "")},
        headers=bearer(world.admin),
    )
    assert r.status_code == 409
    assert r.json() == {"detail": "customer_document_taken"}


async def test_responsable_inscripto_requires_cuit(
    api_client: httpx.AsyncClient, world: World
) -> None:
    ri = {"iva_condition": "responsable_inscripto"}
    for extra in [
        {},
        {"doc_type": "dni", "doc_number": "12345678"},
        {"doc_type": "cuil", "doc_number": VALID_CUIT},
    ]:
        r = await _create(api_client, world.admin, **ri, **extra)
        assert r.status_code == 422, extra
        assert r.json() == {"detail": "cuit_required_for_iva_condition"}
    ok = await _create(api_client, world.admin, **ri, doc_type="cuit", doc_number=VALID_CUIT)
    assert ok.status_code == 201
    # el cambio de condición en PATCH se valida contra el documento resultante
    plain = (await _create(api_client, world.admin, name="Sin doc")).json()
    r = await api_client.patch(f"{URL}/{plain['id']}", json=ri, headers=bearer(world.admin))
    assert r.status_code == 422
    assert r.json() == {"detail": "cuit_required_for_iva_condition"}
    # y no se puede quitar el CUIT a un responsable inscripto
    r = await api_client.patch(
        f"{URL}/{ok.json()['id']}",
        json={"doc_type": None, "doc_number": None},
        headers=bearer(world.admin),
    )
    assert r.status_code == 422
    assert r.json() == {"detail": "cuit_required_for_iva_condition"}


async def test_document_optional_for_consumidor_final_and_monotributo(
    api_client: httpx.AsyncClient, world: World
) -> None:
    assert (
        await _create(api_client, world.admin, iva_condition="consumidor_final")
    ).status_code == 201
    assert (await _create(api_client, world.admin, iva_condition="monotributo")).status_code == 201
    assert (await _create(api_client, world.admin, iva_condition="exento")).status_code == 201


@pytest.mark.parametrize(
    ("doc_type", "doc_number", "code"),
    [
        ("cuit", "20123456785", "invalid_cuit"),
        ("cuil", "2012345678", "invalid_cuit"),
        ("dni", "123456", "invalid_dni"),
        ("dni", "123456789", "invalid_dni"),
        ("dni", "1234567a", "invalid_dni"),
        ("dni", None, "document_incomplete"),
        (None, "12345678", "document_incomplete"),
    ],
)
async def test_invalid_document_is_domain_422(
    api_client: httpx.AsyncClient,
    world: World,
    doc_type: str | None,
    doc_number: str | None,
    code: str,
) -> None:
    r = await _create(api_client, world.admin, doc_type=doc_type, doc_number=doc_number)
    assert r.status_code == 422
    assert r.json() == {"detail": code}


@pytest.mark.parametrize(
    ("field", "limit"),
    [
        ("name", 200),
        ("email", 254),
        ("phone", 50),
        ("address", 300),
        ("city", 100),
        ("postal_code", 20),
        ("doc_number", 20),
        ("payment_terms", 200),
        ("notes", 2000),
    ],
)
async def test_text_max_lengths(
    api_client: httpx.AsyncClient, world: World, field: str, limit: int
) -> None:
    value = "1" * (limit + 1)
    if field == "email":
        value = "a" * 250 + "@x.com"
    extra = {"doc_type": "dni"} if field == "doc_number" else {}
    r = await _create(api_client, world.admin, **{field: value}, **extra)
    assert r.status_code == 422


@pytest.mark.parametrize(
    "bad",
    [
        {"iva_condition": "otra"},
        {"doc_type": "pasaporte", "doc_number": "1234567"},
        {"category": "Gold"},
        {"status": "borrado"},
        {"credit_limit": "-1"},
        {"credit_limit": "1000000000000"},
        {"credit_limit": "1.234"},
        {"name": ""},
        {"email": "no-es-email"},
        {"notes": "a\x00b"},
    ],
)
async def test_enum_and_field_validation(
    api_client: httpx.AsyncClient, world: World, bad: dict[str, object]
) -> None:
    assert (await _create(api_client, world.admin, **bad)).status_code == 422


async def test_not_found_and_cross_tenant(api_client: httpx.AsyncClient, world: World) -> None:
    cid = (await _create(api_client, world.admin)).json()["id"]
    missing = "00000000-0000-0000-0000-000000000001"
    for member, target in [(world.admin, missing), (world.other_owner, cid)]:
        h = bearer(member)
        for r in [
            await api_client.get(f"{URL}/{target}", headers=h),
            await api_client.patch(f"{URL}/{target}", json={"notes": "x"}, headers=h),
            await api_client.delete(f"{URL}/{target}", headers=h),
        ]:
            assert r.status_code == 404
            assert r.json() == {"detail": "customer_not_found"}
    assert (await api_client.get(URL, headers=bearer(world.other_owner))).json()["total"] == 0


async def test_search_filters_sort_and_pagination(
    api_client: httpx.AsyncClient, world: World
) -> None:
    h = bearer(world.admin)
    await _create(api_client, world.admin, name="Ana 100% fiel", category="VIP", email="ana@x.com")
    await _create(
        api_client,
        world.admin,
        name="Beto_z",
        category="Regular",
        doc_type="dni",
        doc_number="30111222",
        iva_condition="monotributo",
    )
    gamma = (
        await _create(
            api_client,
            world.admin,
            name="Carla",
            category="VIP",
            iva_condition="responsable_inscripto",
            doc_type="cuit",
            doc_number=VALID_CUIT,
        )
    ).json()
    await api_client.patch(f"{URL}/{gamma['id']}", json={"status": "inactive"}, headers=h)

    async def names(**params: object) -> list[str]:
        r = await api_client.get(URL, params=params, headers=h)  # type: ignore[arg-type]
        assert r.status_code == 200, r.text
        return [i["name"] for i in r.json()["items"]]

    assert await names() == ["Ana 100% fiel", "Beto_z", "Carla"]
    assert await names(sort="-name") == ["Carla", "Beto_z", "Ana 100% fiel"]
    assert await names(q="%") == ["Ana 100% fiel"]
    assert await names(q="_") == ["Beto_z"]
    assert await names(q="ANA@") == ["Ana 100% fiel"]  # email
    assert await names(q="3011") == ["Beto_z"]  # documento
    assert await names(q="20-12345678") == ["Carla"]  # documento con guiones
    assert await names(category="VIP") == ["Ana 100% fiel", "Carla"]
    assert await names(iva_condition="monotributo") == ["Beto_z"]
    assert await names(status="inactive") == ["Carla"]
    assert await names(category="VIP", status="active") == ["Ana 100% fiel"]
    assert await names(page=2, page_size=2) == ["Carla"]
    assert (await api_client.get(URL, params={"category": "Gold"}, headers=h)).status_code == 422
    assert (await api_client.get(URL, params={"sort": "email"}, headers=h)).status_code == 422
    # el cajero también puede buscar
    rc = await api_client.get(URL, params={"q": "Ana"}, headers=bearer(world.cashier))
    assert rc.status_code == 200 and rc.json()["total"] == 1


PERSONAL = [
    "secreto@cliente.com",
    "9999-8888",
    "Calle Falsa",
    "nota privada",
    "30111222",
    "Rosario",
]


def _assert_no_personal(logs: object) -> None:
    for log in logs:  # type: ignore[attr-defined]
        dump = str(log.data) + log.entity_id + log.action
        for secret in PERSONAL + [VALID_CUIT, OTHER_CUIT, "María"]:
            assert secret not in dump, (log.action, dump)


async def test_delete_soft_and_audit_has_only_identifier(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    cid = (
        await _create(
            api_client,
            world.admin,
            email="secreto@cliente.com",
            phone="11-9999-8888",
            address="Calle Falsa 123",
            notes="nota privada",
            city="Rosario",
            doc_type="dni",
            doc_number="30111222",
        )
    ).json()["id"]
    assert (await api_client.delete(f"{URL}/{cid}", headers=h)).status_code == 204
    assert (await api_client.get(f"{URL}/{cid}", headers=h)).status_code == 404
    assert (await api_client.get(URL, headers=h)).json()["total"] == 0
    assert (await api_client.get(URL, params={"q": "30111222"}, headers=h)).json()["total"] == 0

    row = await admin_db.scalar(select(Customer))
    assert row is not None and row.deleted_at is not None
    logs = (await admin_db.scalars(select(AuditLog).order_by(AuditLog.id))).all()
    assert [log.action for log in logs] == ["customer.created", "customer.deleted"]
    assert logs[-1].entity == "customer" and logs[-1].entity_id == cid
    assert logs[-1].data == {}
    assert logs[0].data == {}
    _assert_no_personal(logs)


async def test_update_audit_flags_document_change_without_values(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    cid = (
        await _create(
            api_client,
            world.admin,
            email="secreto@cliente.com",
            phone="11-9999-8888",
            address="Calle Falsa 123",
            notes="nota privada",
            city="Rosario",
            doc_type="cuit",
            doc_number=VALID_CUIT,
        )
    ).json()["id"]
    r = await api_client.patch(
        f"{URL}/{cid}",
        json={
            "doc_number": OTHER_CUIT,
            "email": "otro@cliente.com",
            "phone": "11-1111-2222",
            "address": "Otra 456",
            "name": "Otro Nombre",
            "category": "Premium",
            "credit_limit": "500",
        },
        headers=h,
    )
    assert r.status_code == 200, r.text
    await api_client.patch(f"{URL}/{cid}", json={"category": "Premium"}, headers=h)  # sin cambios
    logs = (await admin_db.scalars(select(AuditLog).order_by(AuditLog.id))).all()
    assert [log.action for log in logs] == ["customer.created", "customer.updated"]
    data = logs[1].data
    assert set(data["changed"]) == {
        "doc_number",
        "email",
        "phone",
        "address",
        "name",
        "category",
        "credit_limit",
    }
    assert set(data["diff"]) == {"category", "credit_limit"}
    assert data["diff"]["category"] == {"old": "Nuevo", "new": "Premium"}
    assert data["diff"]["credit_limit"] == {"old": "0.00", "new": "500.00"}
    _assert_no_personal(logs)
    dump = str(data)
    for secret in ["otro@", "1111-2222", "Otra 456", "Otro Nombre"]:
        assert secret not in dump


async def test_hostile_input(api_client: httpx.AsyncClient, world: World) -> None:
    h = bearer(world.admin)
    for params, expected in [
        ({"page_size": 0}, 422),
        ({"page_size": 100000}, 422),
        ({"page": 10**17}, 422),
        ({"q": "x" * 10_000}, 422),
        ({"q": "x" * 100}, 200),
        ({"q": "%"}, 200),
        ({"q": "\x00"}, 422),
    ]:
        r = await api_client.get(URL, params=params, headers=h)  # type: ignore[arg-type]
        assert r.status_code == expected, (params, r.status_code)


@pytest.mark.parametrize("token", ["NaN", "Infinity", "1e400", '"NaN"', '"-1"', '"0.001"'])
async def test_credit_limit_out_of_domain_is_422(
    api_client: httpx.AsyncClient, world: World, token: str
) -> None:
    r = await api_client.post(
        URL,
        content=f'{{"name": "X", "credit_limit": {token}}}',
        headers={**bearer(world.admin), "Content-Type": "application/json"},
    )
    assert r.status_code == 422, r.text
