"""Prueba de aceptación de la etapa 0: dos comercios aislados de punta a punta.

Los comercios se crean con la CLI del operador (`app.cli.main`) y se usan solo por la API HTTP.
`main` es síncrona (usa `asyncio.run`), así que se ejecuta en un hilo.
"""

import asyncio
import getpass
from collections.abc import AsyncIterator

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
