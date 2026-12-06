"""Pruebas de aceptación: dos comercios aislados de punta a punta (etapa 0 y etapa 1).

Los comercios se crean con la CLI del operador (`app.cli.main`) y se usan solo por la API HTTP.
`main` es síncrona (usa `asyncio.run`), así que se ejecuta en un hilo.
"""

import asyncio
import getpass
from collections.abc import AsyncIterator
from dataclasses import dataclass
from decimal import Decimal
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import cli
from app.main import create_app
from app.modules.identity.models import Tenant

OWNER_PASSWORD = "clave-del-dueno-123"
CASHIER_PASSWORD = "clave-del-cajero-123"
LOGIN = "/api/v1/auth/login"
ME = "/api/v1/me"
USERS = "/api/v1/users"

# Datos distintivos: cada fragmento de B no puede aparecer jamás en una respuesta dirigida a A.
OWNER_A = "duena.alfa@tienda-a.com"
CASHIER_A = "cajero.alfa@tienda-a.com"
OWNER_B = "dueno.beta@tienda-b.com"
CASHIER_B = "cajero.beta@tienda-b.com"
NAME_A = "Almacen Alfa Zeta"
NAME_B = "Bazar Beta Omega"


async def run_cli(*argv: str) -> int:
    return await asyncio.to_thread(cli.main, list(argv))


@pytest.fixture(autouse=True)
def fake_getpass(monkeypatch: pytest.MonkeyPatch) -> None:
    def fake(prompt: str = "Password: ", stream: object = None) -> str:
        return OWNER_PASSWORD

    monkeypatch.setattr(getpass, "getpass", fake)


@pytest.fixture
async def client() -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=create_app(), client=("127.0.0.1", 123))
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def login(client: httpx.AsyncClient, email: str, password: str) -> dict[str, str]:
    response = await client.post(LOGIN, json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    token = response.json()["access_token"]
    assert token is not None
    return {"Authorization": f"Bearer {token}"}


async def create_cashier(
    client: httpx.AsyncClient, owner: dict[str, str], email: str
) -> httpx.Response:
    return await client.post(
        USERS, headers=owner, json={"email": email, "password": CASHIER_PASSWORD, "role": "cashier"}
    )


async def test_two_tenants_end_to_end_isolation(
    client: httpx.AsyncClient, admin_db: AsyncSession
) -> None:
    # Alta de los dos comercios con la CLI del operador.
    assert (
        await run_cli(
            "create-tenant", "--name", NAME_A, "--slug", "tienda-a", "--owner-email", OWNER_A
        )
        == 0
    )
    assert (
        await run_cli(
            "create-tenant", "--name", NAME_B, "--slug", "tienda-b", "--owner-email", OWNER_B
        )
        == 0
    )

    owner_a = await login(client, OWNER_A, OWNER_PASSWORD)
    owner_b = await login(client, OWNER_B, OWNER_PASSWORD)

    # Cada dueño crea su cajero por la API.
    created_a = await create_cashier(client, owner_a, CASHIER_A)
    created_b = await create_cashier(client, owner_b, CASHIER_B)
    assert created_a.status_code == 201, created_a.text
    assert created_b.status_code == 201, created_b.text

    cashier_a = await login(client, CASHIER_A, CASHIER_PASSWORD)
    cashier_b = await login(client, CASHIER_B, CASHIER_PASSWORD)

    # Lo que B conoce: ids de sus usuarios y de su comercio, emails y nombre.
    users_b = (await client.get(USERS, headers=owner_b)).json()
    me_b = (await client.get(ME, headers=owner_b)).json()
    forbidden_for_a = {
        OWNER_B,
        CASHIER_B,
        NAME_B,
        "tienda-b",
        me_b["tenant"]["id"],
        *(str(member[key]) for member in users_b for key in ("user_id", "membership_id")),
    }
    assert len(forbidden_for_a) >= 7
    a_bodies: list[str] = []

    # (a) el dueño A lista solo sus dos usuarios.
    listing_a = await client.get(USERS, headers=owner_a)
    assert listing_a.status_code == 200
    a_bodies.append(listing_a.text)
    assert sorted(m["email"] for m in listing_a.json()) == sorted([OWNER_A, CASHIER_A])
    assert sorted(m["role"] for m in listing_a.json()) == ["cashier", "owner"]

    # (b) el cajero A no puede listar usuarios.
    denied = await client.get(USERS, headers=cashier_a)
    assert denied.status_code == 403
    a_bodies.append(denied.text)

    # (c) /me informa el comercio propio de cada usuario.
    expected = [
        (owner_a, OWNER_A, NAME_A),
        (cashier_a, CASHIER_A, NAME_A),
        (owner_b, OWNER_B, NAME_B),
        (cashier_b, CASHIER_B, NAME_B),
    ]
    for headers, email, tenant_name in expected:
        me = await client.get(ME, headers=headers)
        assert me.status_code == 200, me.text
        assert me.json()["user"]["email"] == email
        assert me.json()["tenant"]["name"] == tenant_name
        if tenant_name == NAME_A:
            a_bodies.append(me.text)

    # (d) suspender tienda-a: sus dos usuarios reciben 403 en la siguiente petición; B sigue.
    assert await run_cli("suspend-tenant", "--slug", "tienda-a") == 0
    assert await admin_db.scalar(select(Tenant.status).where(Tenant.slug == "tienda-a")) == (
        "suspended"
    )
    for headers in (owner_a, cashier_a):
        for path in (ME, USERS):
            response = await client.get(path, headers=headers)
            assert response.status_code == 403, (path, response.text)
            a_bodies.append(response.text)
    assert (await client.get(ME, headers=owner_b)).status_code == 200
    assert (await client.get(ME, headers=cashier_b)).status_code == 200
    assert (await client.get(USERS, headers=owner_b)).status_code == 200
    assert (await client.get(USERS, headers=cashier_b)).status_code == 403

    # (e) ninguna respuesta dirigida a A contiene datos de B.
    for body in a_bodies:
        for secret in forbidden_for_a:
            assert secret not in body, f"fuga de datos de B en una respuesta de A: {secret}"


# --- Etapa 1: catálogo, terceros e inventario entre dos comercios -----------------------------

CATEGORIES = "/api/v1/categories"
SUPPLIERS = "/api/v1/suppliers"
CUSTOMERS = "/api/v1/customers"
PRODUCTS = "/api/v1/products"

# Valores distintivos por comercio: ninguno es subcadena de otro ni de un precio o saldo derivado.
COST_A = "777.1234"
COST_B = "888.4321"
RESTRICTED_KEYS = {
    "id",
    "name",
    "sku",
    "category_id",
    "description",
    "sale_price",
    "stock_quantity",
    "status",
}
HIDDEN_KEYS = ("cost", "markup_pct", "iva_pct", "ganancias_pct", "iibb_pct", "otros_pct")
HIDDEN_KEYS += ("min_stock", "max_stock", "supplier_id")


@dataclass
class TenantData:
    """Lo que un dueño dio de alta en su comercio (con ids y valores distintivos)."""

    category: dict[str, Any]
    supplier: dict[str, Any]
    customer: dict[str, Any]
    product: dict[str, Any]
    movement: dict[str, Any]
    sku: str
    cost: str

    def fingerprints(self) -> set[str]:
        """Todo lo que identifica a este comercio en una respuesta cruda."""
        return {
            str(self.category["id"]),
            self.category["name"],
            str(self.supplier["id"]),
            self.supplier["name"],
            self.supplier["tax_id"],
            str(self.customer["id"]),
            self.customer["name"],
            self.customer["doc_number"],
            str(self.product["id"]),
            self.product["name"],
            self.sku,
            self.cost,
            str(self.movement["id"]),
        }


class Traffic:
    """Registra el texto crudo de cada respuesta recibida por un grupo de usuarios."""

    def __init__(self, client: httpx.AsyncClient) -> None:
        self.client = client
        self.bodies: list[str] = []

    async def call(
        self, method: str, path: str, headers: dict[str, str], **kwargs: Any
    ) -> httpx.Response:
        response = await self.client.request(method, path, headers=headers, **kwargs)
        self.bodies.append(response.text)
        return response

    async def expect(
        self,
        status_code: int,
        method: str,
        path: str,
        headers: dict[str, str],
        **kwargs: Any,
    ) -> httpx.Response:
        response = await self.call(method, path, headers, **kwargs)
        assert response.status_code == status_code, (
            method,
            path,
            response.status_code,
            response.text,
        )
        return response


async def seed_tenant(
    t: Traffic,
    owner: dict[str, str],
    *,
    tag: str,
    cost: str,
    tax_id: str,
    dni: str,
    initial: str,
) -> TenantData:
    """Categoría, proveedor, cliente, producto con stock inicial y un ajuste de entrada."""
    category = (
        await t.expect(201, "POST", CATEGORIES, owner, json={"name": f"Rubro {tag}"})
    ).json()
    supplier = (
        await t.expect(
            201,
            "POST",
            SUPPLIERS,
            owner,
            json={"name": f"Proveedor {tag}", "tax_id": tax_id, "email": f"compras@{tag}.example"},
        )
    ).json()
    customer = (
        await t.expect(
            201,
            "POST",
            CUSTOMERS,
            owner,
            json={"name": f"Cliente {tag}", "doc_type": "dni", "doc_number": dni},
        )
    ).json()
    sku = f"SKU-{tag.upper()}-001"
    product = (
        await t.expect(
            201,
            "POST",
            PRODUCTS,
            owner,
            json={
                "name": f"Producto {tag}",
                "sku": sku,
                "category_id": category["id"],
                "supplier_id": supplier["id"],
                "cost": cost,
                "markup_pct": "37.5",
                "iva_pct": "21",
                "min_stock": "2",
                "initial_stock": initial,
            },
        )
    ).json()
    movement = (
        await t.expect(
            201,
            "POST",
            f"{PRODUCTS}/{product['id']}/stock-movements",
            owner,
            json={"kind": "adjustment_in", "quantity": "5", "reason": f"Reposición {tag}"},
        )
    ).json()
    assert product["cost"] == cost
    assert Decimal(movement["balance_after"]) == Decimal(initial) + 5
    return TenantData(category, supplier, customer, product, movement, sku, cost)


def assert_no_leak(bodies: list[str], secrets: set[str], who: str) -> None:
    assert len(secrets) >= 8 and all(secrets), secrets
    for body in bodies:
        for secret in secrets:
            assert secret not in body, f"fuga hacia {who}: {secret!r} en {body[:300]}"


async def test_two_tenants_catalog_end_to_end_isolation(
    client: httpx.AsyncClient, admin_db: AsyncSession
) -> None:
    for name, slug, owner_email in ((NAME_A, "tienda-a", OWNER_A), (NAME_B, "tienda-b", OWNER_B)):
        assert (
            await run_cli(
                "create-tenant", "--name", name, "--slug", slug, "--owner-email", owner_email
            )
            == 0
        )
    owner_a = await login(client, OWNER_A, OWNER_PASSWORD)
    owner_b = await login(client, OWNER_B, OWNER_PASSWORD)
    assert (await create_cashier(client, owner_a, CASHIER_A)).status_code == 201
    assert (await create_cashier(client, owner_b, CASHIER_B)).status_code == 201
    cashier_a = await login(client, CASHIER_A, CASHIER_PASSWORD)
    cashier_b = await login(client, CASHIER_B, CASHIER_PASSWORD)

    # Tráfico de A: dueño y cajero juntos; aparte, solo el del cajero.
    a_traffic = Traffic(client)
    cashier_traffic = Traffic(client)
    b_traffic = Traffic(client)

    data_a = await seed_tenant(
        a_traffic, owner_a, tag="alfa", cost=COST_A, tax_id="30-71234567-1",
        dni="30111222", initial="15",
    )  # fmt: skip
    data_b = await seed_tenant(
        b_traffic, owner_b, tag="beta", cost=COST_B, tax_id="30-70123456-8",
        dni="40333444", initial="40",
    )  # fmt: skip
    forbidden_for_a = data_b.fingerprints() | {COST_B, "tienda-b", OWNER_B, CASHIER_B}
    forbidden_for_b = data_a.fingerprints()
    # Los valores de uno no pueden ser subcadena de los del otro (si no, la búsqueda mentiría).
    for mine in data_a.fingerprints():
        assert not any(mine in other or other in mine for other in data_b.fingerprints()), mine
    # El costo de A no es subcadena de nada que el cajero deba ver (precio, saldo, ids).
    assert COST_A not in data_a.product["sale_price"]

    # (a) cada dueño lista solo lo suyo.
    for owner, mine, theirs, traffic in (
        (owner_a, data_a, data_b, a_traffic),
        (owner_b, data_b, data_a, b_traffic),
    ):
        for path, own in (
            (CATEGORIES, mine.category),
            (SUPPLIERS, mine.supplier),
            (CUSTOMERS, mine.customer),
            (PRODUCTS, mine.product),
        ):
            response = await traffic.expect(200, "GET", path, owner)
            page = response.json()
            assert [item["id"] for item in page["items"]] == [own["id"]], path
            assert page["total"] == 1, path
            # Búsqueda por el nombre del otro comercio: nada.
            other_name = {
                CATEGORIES: theirs.category,
                SUPPLIERS: theirs.supplier,
                CUSTOMERS: theirs.customer,
                PRODUCTS: theirs.product,
            }[path]["name"]
            found = await traffic.expect(200, "GET", path, owner, params={"q": other_name})
            assert found.json()["items"] == [], path
        detail = await traffic.expect(200, "GET", f"{PRODUCTS}/{mine.product['id']}", owner)
        assert detail.json()["cost"] == mine.cost
        history = await traffic.expect(
            200, "GET", f"{PRODUCTS}/{mine.product['id']}/stock-movements", owner
        )
        assert [m["id"] for m in history.json()["items"]] == [
            mine.movement["id"],
            history.json()["items"][1]["id"],
        ]
        assert sorted(m["kind"] for m in history.json()["items"]) == ["adjustment_in", "initial"]
        assert history.json()["items"][0]["balance_after"] == mine.movement["balance_after"]

    # (c) pedir por id un recurso de B desde A (y al revés) da 404; también escribir o borrar.
    for owner, theirs, traffic in ((owner_a, data_b, a_traffic), (owner_b, data_a, b_traffic)):
        pid = theirs.product["id"]
        for method, path, kwargs in (
            ("GET", f"{CATEGORIES}/{theirs.category['id']}", {}),
            ("GET", f"{SUPPLIERS}/{theirs.supplier['id']}", {}),
            ("GET", f"{CUSTOMERS}/{theirs.customer['id']}", {}),
            ("GET", f"{PRODUCTS}/{pid}", {}),
            ("PATCH", f"{PRODUCTS}/{pid}", {"json": {"name": "Hackeado"}}),
            ("DELETE", f"{PRODUCTS}/{pid}", {}),
            ("PATCH", f"{CUSTOMERS}/{theirs.customer['id']}", {"json": {"name": "Hackeado"}}),
            ("DELETE", f"{SUPPLIERS}/{theirs.supplier['id']}", {}),
            ("DELETE", f"{CATEGORIES}/{theirs.category['id']}", {}),
            ("GET", f"{PRODUCTS}/{pid}/stock-movements", {}),
            (
                "POST",
                f"{PRODUCTS}/{pid}/stock-movements",
                {"json": {"kind": "adjustment_in", "quantity": "1", "reason": "intruso"}},
            ),
        ):
            await traffic.expect(404, method, path, owner, **kwargs)

    # Errores de negocio de A que podrían nombrar a B: categoría/proveedor ajenos y duplicados.
    base = {
        "name": "Intruso",
        "sku": "SKU-INTRUSO",
        "cost": "10",
        "category_id": data_a.category["id"],
    }
    foreign_category = await a_traffic.call(
        "POST", PRODUCTS, owner_a, json={**base, "category_id": data_b.category["id"]}
    )
    assert foreign_category.status_code in (404, 422), foreign_category.text
    foreign_supplier = await a_traffic.call(
        "POST", PRODUCTS, owner_a, json={**base, "supplier_id": data_b.supplier["id"]}
    )
    assert foreign_supplier.status_code in (404, 422), foreign_supplier.text
    duplicate_sku = await a_traffic.expect(
        409, "POST", PRODUCTS, owner_a, json={**base, "sku": data_a.sku}
    )
    assert duplicate_sku.json() == {"detail": "sku_taken"}
    duplicate_category = await a_traffic.expect(
        409, "POST", CATEGORIES, owner_a, json={"name": data_a.category["name"]}
    )
    assert duplicate_category.json() == {"detail": "category_name_taken"}
    duplicate_customer = await a_traffic.expect(
        409,
        "POST",
        CUSTOMERS,
        owner_a,
        json={"name": "Otro", "doc_type": "dni", "doc_number": data_a.customer["doc_number"]},
    )
    assert duplicate_customer.json() == {"detail": "customer_document_taken"}
    too_much = await a_traffic.expect(
        409,
        "POST",
        f"{PRODUCTS}/{data_a.product['id']}/stock-movements",
        owner_a,
        json={"kind": "adjustment_out", "quantity": "1000", "reason": "demasiado"},
    )
    assert too_much.json() == {"detail": "insufficient_stock"}
    in_use = await a_traffic.expect(409, "DELETE", f"{CATEGORIES}/{data_a.category['id']}", owner_a)
    assert in_use.json() == {"detail": "category_in_use"}
    # El mismo SKU en otro comercio no choca (B puede usar el SKU de A) y A sigue sin verlo.
    reuse = await b_traffic.expect(
        201,
        "POST",
        PRODUCTS,
        owner_b,
        json={**base, "category_id": data_b.category["id"], "sku": data_a.sku},
    )
    assert reuse.json()["sku"] == data_a.sku
    forbidden_for_a.discard(data_a.sku)  # (no es secreto de B: es de A) ni se usa contra A
    forbidden_for_b.discard(data_a.sku)
    # Tras ese alta, B tiene dos productos y A sigue con uno.
    assert (await b_traffic.expect(200, "GET", PRODUCTS, owner_b)).json()["total"] == 2
    assert (await a_traffic.expect(200, "GET", PRODUCTS, owner_a)).json()["total"] == 1

    # (d) el cajero de A: vista restringida, sin costos, sin proveedores ni historial.
    listing = await cashier_traffic.expect(200, "GET", PRODUCTS, cashier_a)
    assert [p["id"] for p in listing.json()["items"]] == [data_a.product["id"]]
    detail = await cashier_traffic.expect(
        200, "GET", f"{PRODUCTS}/{data_a.product['id']}", cashier_a
    )
    for view in (*listing.json()["items"], detail.json()):
        assert set(view) == RESTRICTED_KEYS, set(view) ^ RESTRICTED_KEYS
    assert detail.json()["sale_price"] == data_a.product["sale_price"]
    assert detail.json()["stock_quantity"] == "20.000"
    await cashier_traffic.expect(200, "GET", CATEGORIES, cashier_a)
    await cashier_traffic.expect(200, "GET", CUSTOMERS, cashier_a)
    await cashier_traffic.expect(
        200, "GET", PRODUCTS, cashier_a, params={"q": "alfa", "status": "active"}
    )
    await cashier_traffic.expect(404, "GET", f"{PRODUCTS}/{data_b.product['id']}", cashier_a)
    await cashier_traffic.expect(403, "GET", SUPPLIERS, cashier_a)
    await cashier_traffic.expect(403, "GET", f"{SUPPLIERS}/{data_a.supplier['id']}", cashier_a)
    await cashier_traffic.expect(
        403, "GET", f"{PRODUCTS}/{data_a.product['id']}/stock-movements", cashier_a
    )
    await cashier_traffic.expect(
        403,
        "POST",
        f"{PRODUCTS}/{data_a.product['id']}/stock-movements",
        cashier_a,
        json={"kind": "adjustment_in", "quantity": "1", "reason": "x"},
    )
    await cashier_traffic.expect(403, "POST", CUSTOMERS, cashier_a, json={"name": "No puede"})
    await cashier_traffic.expect(
        403, "PATCH", f"{PRODUCTS}/{data_a.product['id']}", cashier_a, json={"cost": "1"}
    )
    # Ordenar o filtrar por campos ocultos da 400 y no revela valores.
    for params in (
        {"sort": "cost"},
        {"sort": "-markup_pct"},
        {"supplier_id": data_a.supplier["id"]},
        {"stock_level": "bajo"},
    ):
        await cashier_traffic.expect(400, "GET", PRODUCTS, cashier_a, params=params)
    hidden_values = {COST_A, COST_B, data_a.supplier["id"], data_a.supplier["name"], "37.5000"}
    hidden_values |= {f'"{key}"' for key in HIDDEN_KEYS}
    assert_no_leak(cashier_traffic.bodies, hidden_values | forbidden_for_a, "el cajero de A")
    # Y el cajero de B tampoco ve costos, ni los de B ni los de A.
    cashier_b_traffic = Traffic(client)
    await cashier_b_traffic.expect(200, "GET", PRODUCTS, cashier_b)
    await cashier_b_traffic.expect(403, "GET", SUPPLIERS, cashier_b)
    assert_no_leak(
        cashier_b_traffic.bodies, {COST_A, COST_B} | {f'"{key}"' for key in HIDDEN_KEYS}, "cajero B"
    )

    # (b) ninguna respuesta dirigida a A contiene datos de B (y al revés).
    assert_no_leak(a_traffic.bodies, forbidden_for_a, "A")
    assert_no_leak(b_traffic.bodies, forbidden_for_b, "B")

    # (e) suspender tienda-a: ambos usuarios de A reciben 403 en las rutas nuevas; B opera.
    assert await run_cli("suspend-tenant", "--slug", "tienda-a") == 0
    product_a = data_a.product["id"]
    paths = (CATEGORIES, SUPPLIERS, CUSTOMERS, PRODUCTS, f"{PRODUCTS}/{product_a}",
             f"{PRODUCTS}/{product_a}/stock-movements")  # fmt: skip
    suspended = Traffic(client)
    for headers in (owner_a, cashier_a):
        for path in paths:
            response = await suspended.expect(403, "GET", path, headers)
            assert response.json() == {"detail": "tenant_suspended"}, (path, response.text)
        await suspended.expect(
            403, "POST", PRODUCTS, headers, json={**base, "sku": "SKU-SUSPENDIDO"}
        )
    assert_no_leak(suspended.bodies, forbidden_for_a | hidden_values, "A suspendido")
    for path in (CATEGORIES, SUPPLIERS, CUSTOMERS, PRODUCTS):
        await b_traffic.expect(200, "GET", path, owner_b)
    await b_traffic.expect(
        201,
        "POST",
        f"{PRODUCTS}/{data_b.product['id']}/stock-movements",
        owner_b,
        json={"kind": "adjustment_out", "quantity": "1", "reason": "merma"},
    )
    await b_traffic.expect(200, "GET", PRODUCTS, cashier_b)
    await b_traffic.expect(403, "GET", SUPPLIERS, cashier_b)
