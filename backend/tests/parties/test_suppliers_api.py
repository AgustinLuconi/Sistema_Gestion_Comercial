import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditLog
from app.modules.parties.models import Supplier
from tests.factories import bearer
from tests.parties.conftest import World

URL = "/api/v1/suppliers"
VALID_CUIT = "20123456786"
OTHER_CUIT = "20000000060"  # prefijo 2000000006: resto 0, dígito 0


def _body(**over: object) -> dict[str, object]:
    return {"name": "Distribuidora Sur", **over}


async def _create(client: httpx.AsyncClient, member: object, **over: object) -> httpx.Response:
    return await client.post(URL, json=_body(**over), headers=bearer(member))  # type: ignore[arg-type]


async def test_create_get_update_list(api_client: httpx.AsyncClient, world: World) -> None:
    h = bearer(world.admin)
    created = await api_client.post(
        URL,
        json=_body(
            tax_id="20-12345678-6",
            email="ventas@sur.com",
            phone="11-5555-0000",
            address="Calle 1",
            category="Bebidas",
            contact_name="Ana",
            payment_terms="30 días",
            website="https://sur.example",
            notes="nota",
        ),
        headers=h,
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["tax_id"] == VALID_CUIT  # normalizado a solo dígitos
    assert body["status"] == "active"
    assert body["name"] == "Distribuidora Sur"
    sid = body["id"]

    got = await api_client.get(f"{URL}/{sid}", headers=h)
    assert got.status_code == 200
    assert got.json() == body

    patched = await api_client.patch(f"{URL}/{sid}", json={"phone": "11-0000-1111"}, headers=h)
    assert patched.status_code == 200
    assert patched.json()["phone"] == "11-0000-1111"
    assert patched.json()["email"] == "ventas@sur.com"  # parcial: lo demás no cambia
    assert patched.json()["tax_id"] == VALID_CUIT

    listed = await api_client.get(URL, headers=h)
    assert listed.status_code == 200
    assert listed.json()["total"] == 1
    assert listed.json()["page"] == 1
    assert listed.json()["page_size"] == 50
    assert [i["id"] for i in listed.json()["items"]] == [sid]


async def test_roles(api_client: httpx.AsyncClient, world: World) -> None:
    sid = (await _create(api_client, world.admin)).json()["id"]
    for member, allowed in [(world.owner, True), (world.admin, True), (world.cashier, False)]:
        h = bearer(member)
        responses = [
            await api_client.get(URL, headers=h),
            await api_client.get(f"{URL}/{sid}", headers=h),
            await api_client.post(URL, json=_body(name=f"X {member.role}"), headers=h),
            await api_client.patch(f"{URL}/{sid}", json={"notes": "n"}, headers=h),
        ]
        codes = [r.status_code for r in responses]
        if allowed:
            assert codes == [200, 200, 201, 200], member.role
        else:
            assert codes == [403, 403, 403, 403], member.role
    assert (
        await api_client.delete(f"{URL}/{sid}", headers=bearer(world.cashier))
    ).status_code == 403
    assert (await api_client.delete(f"{URL}/{sid}", headers=bearer(world.owner))).status_code == 204
    assert (await api_client.get(URL)).status_code == 401


async def test_duplicate_tax_id_conflicts_within_tenant_only(
    api_client: httpx.AsyncClient, world: World
) -> None:
    first = await _create(api_client, world.admin, tax_id=VALID_CUIT)
    assert first.status_code == 201
    dup = await _create(api_client, world.owner, name="Otro", tax_id="20-12345678-6")
    assert dup.status_code == 409
    assert dup.json() == {"detail": "supplier_tax_id_taken"}
    other = await _create(api_client, world.other_owner, tax_id=VALID_CUIT)
    assert other.status_code == 201

    # tras borrar, el CUIT se puede reutilizar
    gone = await api_client.delete(f"{URL}/{first.json()['id']}", headers=bearer(world.admin))
    assert gone.status_code == 204
    again = await _create(api_client, world.admin, tax_id=VALID_CUIT)
    assert again.status_code == 201


async def test_update_to_taken_tax_id_conflicts(
    api_client: httpx.AsyncClient, world: World
) -> None:
    await _create(api_client, world.admin, tax_id=VALID_CUIT)
    second = (await _create(api_client, world.admin, name="B")).json()
    r = await api_client.patch(
        f"{URL}/{second['id']}", json={"tax_id": VALID_CUIT}, headers=bearer(world.admin)
    )
    assert r.status_code == 409
    assert r.json() == {"detail": "supplier_tax_id_taken"}


async def test_tax_id_optional_and_many_without(
    api_client: httpx.AsyncClient, world: World
) -> None:
    assert (await _create(api_client, world.admin, name="A")).status_code == 201
    assert (await _create(api_client, world.admin, name="B", tax_id="")).status_code == 201
    assert (await _create(api_client, world.admin, name="C", tax_id=None)).status_code == 201


@pytest.mark.parametrize("bad", [VALID_CUIT[:-1] + "5", "2012345678", "abcdefghijk"])
async def test_invalid_cuit_is_domain_422(
    api_client: httpx.AsyncClient, world: World, bad: str
) -> None:
    r = await _create(api_client, world.admin, tax_id=bad)
    assert r.status_code == 422
    assert r.json() == {"detail": "invalid_cuit"}


async def test_invalid_cuit_on_patch(api_client: httpx.AsyncClient, world: World) -> None:
    sid = (await _create(api_client, world.admin)).json()["id"]
    r = await api_client.patch(
        f"{URL}/{sid}", json={"tax_id": "20123456785"}, headers=bearer(world.admin)
    )
    assert r.status_code == 422
    assert r.json() == {"detail": "invalid_cuit"}


@pytest.mark.parametrize(
    ("field", "limit"),
    [
        ("name", 200),
        ("contact_name", 200),
        ("email", 254),
        ("phone", 50),
        ("address", 300),
        ("category", 100),
        ("payment_terms", 200),
        ("website", 300),
        ("notes", 2000),
    ],
)
async def test_text_max_lengths(
    api_client: httpx.AsyncClient, world: World, field: str, limit: int
) -> None:
    value = "a" * (limit + 1)
    if field == "email":
        value = "a" * 250 + "@x.com"
    r = await _create(api_client, world.admin, **{field: value})
    assert r.status_code == 422


async def test_name_required_and_enum_status(api_client: httpx.AsyncClient, world: World) -> None:
    h = bearer(world.admin)
    assert (await api_client.post(URL, json={}, headers=h)).status_code == 422
    assert (await api_client.post(URL, json={"name": "  "}, headers=h)).status_code == 422
    assert (await _create(api_client, world.admin, status="deleted")).status_code == 422
    sid = (await _create(api_client, world.admin)).json()["id"]
    assert (
        await api_client.patch(f"{URL}/{sid}", json={"name": None}, headers=h)
    ).status_code == 422
    assert (
        await api_client.patch(f"{URL}/{sid}", json={"status": None}, headers=h)
    ).status_code == 422


async def test_not_found(api_client: httpx.AsyncClient, world: World) -> None:
    h = bearer(world.admin)
    missing = "00000000-0000-0000-0000-000000000001"
    for r in [
        await api_client.get(f"{URL}/{missing}", headers=h),
        await api_client.patch(f"{URL}/{missing}", json={"notes": "x"}, headers=h),
        await api_client.delete(f"{URL}/{missing}", headers=h),
    ]:
        assert r.status_code == 404
        assert r.json() == {"detail": "supplier_not_found"}
    assert (await api_client.get(f"{URL}/not-a-uuid", headers=h)).status_code == 422


async def test_cross_tenant_is_not_found(api_client: httpx.AsyncClient, world: World) -> None:
    sid = (await _create(api_client, world.admin)).json()["id"]
    h = bearer(world.other_owner)
    assert (await api_client.get(f"{URL}/{sid}", headers=h)).status_code == 404
    assert (
        await api_client.patch(f"{URL}/{sid}", json={"notes": "x"}, headers=h)
    ).status_code == 404
    assert (await api_client.delete(f"{URL}/{sid}", headers=h)).status_code == 404
    assert (await api_client.get(URL, headers=h)).json()["total"] == 0


async def test_search_filters_sort_and_pagination(
    api_client: httpx.AsyncClient, world: World
) -> None:
    h = bearer(world.admin)
    await _create(api_client, world.admin, name="Alfa 100% puro", category="Bebidas")
    await _create(api_client, world.admin, name="Beta_x", category="Limpieza", contact_name="Zoe")
    gamma = (await _create(api_client, world.admin, name="Gamma", category="Bebidas")).json()
    await api_client.patch(f"{URL}/{gamma['id']}", json={"status": "inactive"}, headers=h)

    async def names(**params: object) -> list[str]:
        r = await api_client.get(URL, params=params, headers=h)  # type: ignore[arg-type]
        assert r.status_code == 200, r.text
        return [i["name"] for i in r.json()["items"]]

    assert await names() == ["Alfa 100% puro", "Beta_x", "Gamma"]
    assert await names(sort="-name") == ["Gamma", "Beta_x", "Alfa 100% puro"]
    assert await names(q="%") == ["Alfa 100% puro"]  # el comodín no devuelve todo
    assert await names(q="_") == ["Beta_x"]
    assert await names(q="\\") == []
    assert await names(q="ZOE") == ["Beta_x"]  # contacto, sin distinguir mayúsculas
    assert await names(status="inactive") == ["Gamma"]
    assert await names(category="Bebidas") == ["Alfa 100% puro", "Gamma"]
    assert await names(category="Bebidas", status="active") == ["Alfa 100% puro"]
    assert await names(page=2, page_size=2) == ["Gamma"]
    r = await api_client.get(URL, params={"page_size": 2}, headers=h)
    assert r.json()["total"] == 3
    assert (await api_client.get(URL, params={"sort": "tax_id"}, headers=h)).status_code == 422
    assert (await api_client.get(URL, params={"status": "x"}, headers=h)).status_code == 422


async def test_delete_is_soft_and_audited_without_personal_data(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    sid = (
        await _create(
            api_client,
            world.admin,
            tax_id=VALID_CUIT,
            email="secreto@proveedor.com",
            phone="11-9999-8888",
            address="Calle Falsa 123",
            notes="nota privada",
        )
    ).json()["id"]
    assert (await api_client.delete(f"{URL}/{sid}", headers=h)).status_code == 204
    assert (await api_client.get(f"{URL}/{sid}", headers=h)).status_code == 404
    assert (await api_client.get(URL, headers=h)).json()["total"] == 0
    assert (await api_client.get(URL, params={"q": "Distribuidora"}, headers=h)).json()[
        "total"
    ] == 0

    row = await admin_db.scalar(select(Supplier))
    assert row is not None and row.deleted_at is not None
    logs = (await admin_db.scalars(select(AuditLog).order_by(AuditLog.id))).all()
    assert [log.action for log in logs] == ["supplier.created", "supplier.deleted"]
    deleted = logs[-1]
    assert deleted.entity == "supplier" and deleted.entity_id == sid
    assert deleted.actor_user_id == world.admin.user_id
    assert deleted.data == {}
    _assert_no_personal(logs)


def _assert_no_personal(logs: object) -> None:
    for log in logs:  # type: ignore[attr-defined]
        dump = str(log.data)
        for secret in ["secreto@", "9999-8888", "Calle Falsa", "nota privada", "@proveedor"]:
            assert secret not in dump, (log.action, dump)


async def test_update_audit_records_document_change_without_personal_data(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    sid = (
        await _create(
            api_client,
            world.admin,
            email="secreto@proveedor.com",
            phone="11-9999-8888",
            address="Calle Falsa 123",
            notes="nota privada",
            tax_id=VALID_CUIT,
        )
    ).json()["id"]
    r = await api_client.patch(
        f"{URL}/{sid}",
        json={
            "tax_id": OTHER_CUIT,
            "email": "otro@proveedor.com",
            "phone": "11-1111-2222",
            "address": "Otra 456",
            "notes": "nota privada 2",
            "status": "inactive",
        },
        headers=h,
    )
    assert r.status_code == 200, r.text
    # un PATCH sin cambios no deja rastro
    await api_client.patch(f"{URL}/{sid}", json={"status": "inactive"}, headers=h)
    logs = (await admin_db.scalars(select(AuditLog).order_by(AuditLog.id))).all()
    assert [log.action for log in logs] == ["supplier.created", "supplier.updated"]
    updated = logs[1]
    assert set(updated.data["changed"]) == {
        "tax_id",
        "email",
        "phone",
        "address",
        "notes",
        "status",
    }
    assert updated.data["diff"]["tax_id"] == {"old": VALID_CUIT, "new": OTHER_CUIT}
    assert updated.data["diff"]["status"] == {"old": "active", "new": "inactive"}
    assert set(updated.data["diff"]) == {"tax_id", "status"}
    _assert_no_personal(logs)
    assert "otro@" not in str(updated.data) and "Otra 456" not in str(updated.data)


async def test_hostile_input(api_client: httpx.AsyncClient, world: World) -> None:
    h = bearer(world.admin)
    for params, expected in [
        ({"page_size": 0}, 422),
        ({"page_size": 100000}, 422),
        ({"page": 10**17}, 422),
        ({"page": 0}, 422),
        ({"q": "x" * 10_000}, 422),
        ({"q": "x" * 100}, 200),
        ({"q": "%"}, 200),
        ({"q": "\x00"}, 422),
    ]:
        r = await api_client.get(URL, params=params, headers=h)  # type: ignore[arg-type]
        assert r.status_code == expected, (params, r.status_code)
        assert r.status_code < 500


async def test_nul_character_in_text_is_422_not_500(
    api_client: httpx.AsyncClient, world: World
) -> None:
    r = await _create(api_client, world.admin, notes="a\x00b")
    assert r.status_code == 422
    r = await _create(api_client, world.admin, name="a\x00b")
    assert r.status_code == 422
