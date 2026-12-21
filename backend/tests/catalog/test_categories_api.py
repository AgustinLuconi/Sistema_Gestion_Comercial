import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditLog
from app.modules.catalog.models import Category
from tests.catalog.conftest import CATEGORIES, PRODUCTS, World, new_category, new_product
from tests.factories import bearer

MISSING = "00000000-0000-0000-0000-000000000001"


async def test_create_get_update_list_delete(api_client: httpx.AsyncClient, world: World) -> None:
    h = bearer(world.admin)
    created = await api_client.post(CATEGORIES, json={"name": "  Bebidas  "}, headers=h)
    assert created.status_code == 201, created.text
    body = created.json()
    assert set(body) == {"id", "name", "created_at", "updated_at"}
    assert body["name"] == "Bebidas"
    cid = body["id"]

    got = await api_client.get(f"{CATEGORIES}/{cid}", headers=h)
    assert got.status_code == 200 and got.json() == body

    patched = await api_client.patch(f"{CATEGORIES}/{cid}", json={"name": "Gaseosas"}, headers=h)
    assert patched.status_code == 200, patched.text
    assert patched.json()["name"] == "Gaseosas"

    listed = await api_client.get(CATEGORIES, headers=h)
    assert listed.status_code == 200
    assert listed.json()["total"] == 1
    assert [i["name"] for i in listed.json()["items"]] == ["Gaseosas"]

    assert (await api_client.delete(f"{CATEGORIES}/{cid}", headers=h)).status_code == 204
    assert (await api_client.get(f"{CATEGORIES}/{cid}", headers=h)).status_code == 404
    assert (await api_client.get(CATEGORIES, headers=h)).json()["total"] == 0


async def test_roles(api_client: httpx.AsyncClient, world: World) -> None:
    cid = await new_category(api_client, world.admin)
    for member, can_write in [(world.owner, True), (world.admin, True), (world.cashier, False)]:
        h = bearer(member)
        assert (await api_client.get(CATEGORIES, headers=h)).status_code == 200
        assert (await api_client.get(f"{CATEGORIES}/{cid}", headers=h)).status_code == 200
        codes = [
            (
                await api_client.post(CATEGORIES, json={"name": f"X {member.role}"}, headers=h)
            ).status_code,
            (
                await api_client.patch(
                    f"{CATEGORIES}/{cid}", json={"name": f"Y {member.role}"}, headers=h
                )
            ).status_code,
        ]
        assert codes == ([201, 200] if can_write else [403, 403]), member.role
    hc = bearer(world.cashier)
    assert (await api_client.delete(f"{CATEGORIES}/{cid}", headers=hc)).status_code == 403
    assert (await api_client.get(CATEGORIES)).status_code == 401
    assert (await api_client.post(CATEGORIES, json={"name": "Z"})).status_code == 401


async def test_name_unique_ignoring_case_within_tenant(
    api_client: httpx.AsyncClient, world: World
) -> None:
    h = bearer(world.admin)
    first = await new_category(api_client, world.admin, "Bebidas")
    for name in ["Bebidas", "BEBIDAS", " bebidas "]:
        r = await api_client.post(CATEGORIES, json={"name": name}, headers=h)
        assert r.status_code == 409, name
        assert r.json() == {"detail": "category_name_taken"}
    # otro comercio puede usar el mismo nombre
    await new_category(api_client, world.other_owner, "Bebidas")
    # tras borrar, el nombre se libera
    assert (await api_client.delete(f"{CATEGORIES}/{first}", headers=h)).status_code == 204
    await new_category(api_client, world.admin, "bebidas")


async def test_rename_to_taken_name_conflicts(api_client: httpx.AsyncClient, world: World) -> None:
    h = bearer(world.admin)
    await new_category(api_client, world.admin, "Bebidas")
    other = await new_category(api_client, world.admin, "Limpieza")
    r = await api_client.patch(f"{CATEGORIES}/{other}", json={"name": "BEBIDAS"}, headers=h)
    assert r.status_code == 409
    assert r.json() == {"detail": "category_name_taken"}
    # renombrar a sí misma con otras mayúsculas está permitido
    r = await api_client.patch(f"{CATEGORIES}/{other}", json={"name": "LIMPIEZA"}, headers=h)
    assert r.status_code == 200 and r.json()["name"] == "LIMPIEZA"


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"name": ""},
        {"name": "   "},
        {"name": None},
        {"name": "a" * 101},
        {"name": "a\x00b"},
        {"name": "ok", "extra": 1},
    ],
)
async def test_invalid_body(api_client: httpx.AsyncClient, world: World, body: object) -> None:
    h = bearer(world.admin)
    assert (await api_client.post(CATEGORIES, json=body, headers=h)).status_code == 422
    cid = await new_category(api_client, world.admin, "Base")
    if body:
        r = await api_client.patch(f"{CATEGORIES}/{cid}", json=body, headers=h)
        assert r.status_code == 422


async def test_not_found_and_other_tenant(api_client: httpx.AsyncClient, world: World) -> None:
    h = bearer(world.admin)
    for r in [
        await api_client.get(f"{CATEGORIES}/{MISSING}", headers=h),
        await api_client.patch(f"{CATEGORIES}/{MISSING}", json={"name": "x"}, headers=h),
        await api_client.delete(f"{CATEGORIES}/{MISSING}", headers=h),
    ]:
        assert r.status_code == 404
        assert r.json() == {"detail": "category_not_found"}
    cid = await new_category(api_client, world.admin)
    ho = bearer(world.other_owner)
    assert (await api_client.get(f"{CATEGORIES}/{cid}", headers=ho)).status_code == 404
    assert (await api_client.delete(f"{CATEGORIES}/{cid}", headers=ho)).status_code == 404
    assert (await api_client.get(CATEGORIES, headers=ho)).json()["total"] == 0


async def test_category_with_products_cannot_be_deleted(
    api_client: httpx.AsyncClient, world: World
) -> None:
    h = bearer(world.admin)
    cid = await new_category(api_client, world.admin)
    product = await new_product(api_client, world.admin, cid, status="inactive")
    r = await api_client.delete(f"{CATEGORIES}/{cid}", headers=h)
    assert r.status_code == 409
    assert r.json() == {"detail": "category_in_use"}
    # un producto borrado ya no la retiene
    assert (await api_client.delete(f"{PRODUCTS}/{product['id']}", headers=h)).status_code == 204
    assert (await api_client.delete(f"{CATEGORIES}/{cid}", headers=h)).status_code == 204


async def test_delete_is_soft_and_audited(
    api_client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    h = bearer(world.admin)
    cid = await new_category(api_client, world.admin)
    assert (await api_client.delete(f"{CATEGORIES}/{cid}", headers=h)).status_code == 204
    assert (await api_client.delete(f"{CATEGORIES}/{cid}", headers=h)).status_code == 404
    row = await admin_db.scalar(select(Category))
    assert row is not None and row.deleted_at is not None
    log = await admin_db.scalar(select(AuditLog).where(AuditLog.action == "category.deleted"))
    assert log is not None
    assert log.entity == "category" and log.entity_id == cid
    assert log.actor_user_id == world.admin.user_id
    assert log.data == {"name": "Bebidas"}


async def test_search_sort_pagination_and_total(
    api_client: httpx.AsyncClient, world: World
) -> None:
    h = bearer(world.admin)
    for name in ["Bebidas 100%", "Lim_pieza", "Almacén", "Bazar"]:
        await new_category(api_client, world.admin, name)

    async def names(**params: object) -> tuple[list[str], int]:
        r = await api_client.get(CATEGORIES, params=params, headers=h)  # type: ignore[arg-type]
        assert r.status_code == 200, r.text
        return [i["name"] for i in r.json()["items"]], r.json()["total"]

    assert await names() == (["Almacén", "Bazar", "Bebidas 100%", "Lim_pieza"], 4)
    assert (await names(sort="-name"))[0] == ["Lim_pieza", "Bebidas 100%", "Bazar", "Almacén"]
    assert await names(q="%") == (["Bebidas 100%"], 1)
    assert await names(q="_") == (["Lim_pieza"], 1)
    assert await names(q="ba") == (["Bazar"], 1)
    assert await names(q="\\") == ([], 0)
    assert await names(page=2, page_size=3) == (["Lim_pieza"], 4)
    for params in [
        {"page_size": 0},
        {"page_size": 100000},
        {"q": "x" * 10_000},
        {"q": "\x00"},
        {"sort": "id"},
    ]:
        r = await api_client.get(CATEGORIES, params=params, headers=h)
        assert r.status_code == 422, params
