"""Principal por petición, permisos por endpoint y gestión de usuarios del comercio."""

import asyncio
import logging
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import httpx
import jwt
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditLog
from app.core.db import tenant_session
from app.core.permissions import Permission, Role, permissions_for
from app.core.security import create_access_token, hash_password, verify_password
from app.main import create_app
from app.modules.identity import service
from app.modules.identity.deps import Principal, get_principal
from app.modules.identity.models import Membership, Tenant, User

PASSWORD = "clave-correcta-123"
PASSWORD_HASH = hash_password(PASSWORD)
NEW_PASSWORD = "una-clave-segura"
LOGIN = "/api/v1/auth/login"
ME = "/api/v1/me"
USERS = "/api/v1/users"


@dataclass(frozen=True)
class Member:
    user_id: uuid.UUID
    tenant_id: uuid.UUID
    membership_id: uuid.UUID
    email: str
    role: Role


@dataclass(frozen=True)
class World:
    tenant_a: uuid.UUID
    tenant_b: uuid.UUID
    owner: Member  # dueño de A
    admin: Member  # admin de A
    cashier: Member  # cajero de A
    owner_b: Member  # dueño de B
    owner_in_b: Member  # el usuario de `owner` también es cajero en B


async def add_tenant(db: AsyncSession, slug: str, name: str) -> uuid.UUID:
    tenant = Tenant(name=name, slug=slug)
    db.add(tenant)
    await db.flush()
    return tenant.id


async def add_member(
    db: AsyncSession,
    tenant_id: uuid.UUID,
    email: str,
    role: Role,
    *,
    status: str = "active",
    user_id: uuid.UUID | None = None,
) -> Member:
    if user_id is None:
        user = User(email=email, password_hash=PASSWORD_HASH)
        db.add(user)
        await db.flush()
        user_id = user.id
    membership = Membership(tenant_id=tenant_id, user_id=user_id, role=role.value, status=status)
    db.add(membership)
    await db.flush()
    return Member(user_id, tenant_id, membership.id, email, role)


@pytest.fixture
async def world(admin_db: AsyncSession) -> World:
    tenant_a = await add_tenant(admin_db, "comercio-a", "Comercio A")
    tenant_b = await add_tenant(admin_db, "comercio-b", "Comercio B")
    owner = await add_member(admin_db, tenant_a, "duena@a.com", Role.owner)
    admin = await add_member(admin_db, tenant_a, "admin@a.com", Role.admin)
    cashier = await add_member(admin_db, tenant_a, "cajero@a.com", Role.cashier)
    owner_b = await add_member(admin_db, tenant_b, "dueno@b.com", Role.owner)
    owner_in_b = await add_member(
        admin_db, tenant_b, owner.email, Role.cashier, user_id=owner.user_id
    )
    await admin_db.commit()
    return World(tenant_a, tenant_b, owner, admin, cashier, owner_b, owner_in_b)


@pytest.fixture
def app() -> FastAPI:
    return create_app()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def headers_for(member: Member, *, role: Role | None = None) -> dict[str, str]:
    """Token firmado como lo emitiría el login (el rol del token puede forzarse)."""
    token = create_access_token(
        user_id=member.user_id, tenant_id=member.tenant_id, role=role or member.role
    )
    return bearer(token)


async def login_headers(client: httpx.AsyncClient, member: Member) -> dict[str, str]:
    """Access token real, emitido por `POST /auth/login`."""
    response = await client.post(
        LOGIN,
        json={"email": member.email, "password": PASSWORD, "tenant_id": str(member.tenant_id)},
    )
    assert response.status_code == 200, response.text
    return bearer(response.json()["access_token"])


def member_json(member: Member, *, status: str = "active") -> dict[str, str]:
    return {
        "membership_id": str(member.membership_id),
        "user_id": str(member.user_id),
        "email": member.email,
        "role": member.role.value,
        "status": status,
    }


async def membership_state(db: AsyncSession, membership_id: uuid.UUID) -> tuple[str, str]:
    row = (
        await db.execute(
            select(Membership.role, Membership.status).where(Membership.id == membership_id)
        )
    ).one()
    await db.commit()
    return row[0], row[1]


async def audit_rows(db: AsyncSession) -> list[AuditLog]:
    rows = list(
        (
            await db.scalars(
                select(AuditLog).order_by(AuditLog.id).execution_options(populate_existing=True)
            )
        ).all()
    )
    await db.commit()
    return rows


async def count_users(db: AsyncSession, email: str) -> int:
    count = await db.scalar(
        select(func.count()).select_from(User).where(func.lower(User.email) == email.lower())
    )
    await db.commit()
    return count or 0


# --- Brief ---------------------------------------------------------------------------------


async def test_me_returns_role_and_permissions(client: httpx.AsyncClient, world: World) -> None:
    headers = await login_headers(client, world.cashier)

    response = await client.get(ME, headers=headers)

    assert response.status_code == 200, response.text
    assert response.json() == {
        "user": {"id": str(world.cashier.user_id), "email": "cajero@a.com"},
        "tenant": {"id": str(world.tenant_a), "name": "Comercio A"},
        "role": "cashier",
        "permissions": ["cash.own", "catalog.read", "sales.create"],
    }

    # El mismo usuario en dos comercios: rol y permisos son los del comercio del token.
    in_a = (await client.get(ME, headers=headers_for(world.owner))).json()
    assert in_a["tenant"] == {"id": str(world.tenant_a), "name": "Comercio A"}
    assert in_a["role"] == "owner"
    assert in_a["permissions"] == sorted(p.value for p in Permission)
    in_b = (await client.get(ME, headers=headers_for(world.owner_in_b))).json()
    assert in_b["tenant"] == {"id": str(world.tenant_b), "name": "Comercio B"}
    assert in_b["role"] == "cashier"
    assert in_b["permissions"] == ["cash.own", "catalog.read", "sales.create"]


async def test_me_without_membership_gives_401(
    app: FastAPI, client: httpx.AsyncClient, world: World
) -> None:
    """Si la membresía desaparece entre el principal y el perfil, `/me` responde 401."""
    ghost = Principal(
        user_id=uuid.uuid4(),
        tenant_id=world.tenant_a,
        role=Role.cashier,
        permissions=permissions_for(Role.cashier),
    )

    async def fake_principal() -> Principal:
        return ghost

    app.dependency_overrides[get_principal] = fake_principal
    try:
        response = await client.get(ME, headers=headers_for(world.cashier))
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 401, response.text
    assert response.json() == {"detail": "invalid_token"}
    assert response.headers["www-authenticate"] == "Bearer"


async def test_cashier_and_admin_cannot_manage_users(
    client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    new_user = {"email": "intruso@a.com", "password": NEW_PASSWORD, "role": "cashier"}
    for member in (world.cashier, world.admin):
        headers = headers_for(member)
        listing = await client.get(USERS, headers=headers)
        assert listing.status_code == 403
        assert listing.json() == {"detail": "forbidden"}
        created = await client.post(USERS, json=new_user, headers=headers)
        assert created.status_code == 403
        patched = await client.patch(
            f"{USERS}/{world.cashier.membership_id}", json={"role": "admin"}, headers=headers
        )
        assert patched.status_code == 403

    assert await count_users(admin_db, "intruso@a.com") == 0
    assert await membership_state(admin_db, world.cashier.membership_id) == ("cashier", "active")

    response = await client.get(USERS, headers=headers_for(world.owner))
    assert response.status_code == 200


async def test_owner_creates_user_and_audit_row_is_written(
    client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    response = await client.post(
        USERS,
        json={"email": "  Nueva@Shop.COM ", "password": NEW_PASSWORD, "role": "cashier"},
        headers=headers_for(world.owner),
    )

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["email"] == "nueva@shop.com"
    assert body["role"] == "cashier"
    assert body["status"] == "active"
    membership_id = uuid.UUID(body["membership_id"])
    user_id = uuid.UUID(body["user_id"])

    # La membresía existe y se lee de vuelta a través de RLS (sc_app, comercio A).
    listing = await client.get(USERS, headers=headers_for(world.owner))
    assert body in listing.json()
    async with tenant_session(tenant_id=world.tenant_a) as session:
        row = (
            await session.execute(
                select(Membership.tenant_id, Membership.user_id, Membership.role).where(
                    Membership.id == membership_id
                )
            )
        ).one()
    assert row == (world.tenant_a, user_id, "cashier")
    # Desde otro comercio no se ve.
    async with tenant_session(tenant_id=world.tenant_b) as session:
        hidden = await session.scalar(select(Membership.id).where(Membership.id == membership_id))
    assert hidden is None

    rows = await audit_rows(admin_db)
    assert len(rows) == 1
    audit = rows[0]
    assert audit.tenant_id == world.tenant_a
    assert audit.actor_user_id == world.owner.user_id
    assert audit.action == "user.created"
    assert audit.entity == "membership"
    assert audit.entity_id == str(membership_id)
    assert NEW_PASSWORD not in str(audit.data)

    stored_hash = await admin_db.scalar(select(User.password_hash).where(User.id == user_id))
    await admin_db.commit()
    assert stored_hash is not None
    assert stored_hash.startswith("$argon2id$")
    assert verify_password(NEW_PASSWORD, stored_hash)

    # La persona nueva puede entrar y queda como cajera del comercio A.
    login = await client.post(LOGIN, json={"email": "nueva@shop.com", "password": NEW_PASSWORD})
    assert login.status_code == 200, login.text
    me = await client.get(ME, headers=bearer(login.json()["access_token"]))
    assert me.json()["tenant"]["id"] == str(world.tenant_a)
    assert me.json()["role"] == "cashier"


async def test_duplicate_email_conflict(
    client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    headers = headers_for(world.owner)
    # Email de otro comercio (con otras mayúsculas) y email del propio comercio.
    for email in ("DUENO@b.com", " cajero@A.com"):
        response = await client.post(
            USERS,
            json={"email": email, "password": NEW_PASSWORD, "role": "cashier"},
            headers=headers,
        )
        assert response.status_code == 409, response.text
        assert response.json() == {"detail": "email_taken"}
    assert await audit_rows(admin_db) == []

    # Dos altas simultáneas con el mismo email: una gana y la otra recibe 409, nunca 500.
    body = {"email": "doble@shop.com", "password": NEW_PASSWORD, "role": "admin"}
    first, second = await asyncio.gather(
        client.post(USERS, json=body, headers=headers),
        client.post(USERS, json=body, headers=headers),
    )
    assert sorted([first.status_code, second.status_code]) == [201, 409]
    assert await count_users(admin_db, "doble@shop.com") == 1
    assert len(await audit_rows(admin_db)) == 1


async def test_owner_cannot_see_or_modify_other_tenant_memberships(
    client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    headers = headers_for(world.owner)

    listing = await client.get(USERS, headers=headers)

    assert listing.status_code == 200
    # Ni las membresías de B ni la propia del usuario en B (que RLS le deja leer por user_id).
    assert sorted(listing.json(), key=lambda m: m["email"]) == [
        member_json(world.admin),
        member_json(world.cashier),
        member_json(world.owner),
    ]

    for foreign in (world.owner_b, world.owner_in_b):
        response = await client.patch(
            f"{USERS}/{foreign.membership_id}", json={"status": "disabled"}, headers=headers
        )
        assert response.status_code == 404
        assert response.json() == {"detail": "membership_not_found"}
    assert await membership_state(admin_db, world.owner_b.membership_id) == ("owner", "active")
    assert await membership_state(admin_db, world.owner_in_b.membership_id) == (
        "cashier",
        "active",
    )
    assert await audit_rows(admin_db) == []


async def test_cannot_disable_last_owner(
    client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    url = f"{USERS}/{world.owner.membership_id}"
    headers = headers_for(world.owner)

    for change in ({"status": "disabled"}, {"role": "admin"}, {"role": "cashier"}):
        response = await client.patch(url, json=change, headers=headers)
        assert response.status_code == 409, change
        assert response.json() == {"detail": "last_owner"}

    # Un dueño deshabilitado no cuenta como dueño activo.
    await add_member(admin_db, world.tenant_a, "ex-duena@a.com", Role.owner, status="disabled")
    await admin_db.commit()
    response = await client.patch(url, json={"status": "disabled"}, headers=headers)
    assert response.status_code == 409
    assert await membership_state(admin_db, world.owner.membership_id) == ("owner", "active")
    assert await audit_rows(admin_db) == []

    # Con otro dueño activo sí se puede degradar al primero; luego el segundo es el último.
    second = await add_member(admin_db, world.tenant_a, "socia@a.com", Role.owner)
    await admin_db.commit()
    response = await client.patch(url, json={"role": "admin"}, headers=headers)
    assert response.status_code == 200, response.text
    assert await membership_state(admin_db, world.owner.membership_id) == ("admin", "active")
    response = await client.patch(
        f"{USERS}/{second.membership_id}",
        json={"status": "disabled"},
        headers=headers_for(second),
    )
    assert response.status_code == 409
    assert response.json() == {"detail": "last_owner"}


async def test_live_token_rejected_after_tenant_suspended(
    client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    headers = await login_headers(client, world.cashier)
    assert (await client.get(ME, headers=headers)).status_code == 200

    await admin_db.execute(
        update(Tenant).where(Tenant.id == world.tenant_a).values(status="suspended")
    )
    await admin_db.commit()

    response = await client.get(ME, headers=headers)
    assert response.status_code == 403
    assert response.json() == {"detail": "tenant_suspended"}
    response = await client.get(USERS, headers=headers_for(world.owner))
    assert response.status_code == 403
    assert response.json() == {"detail": "tenant_suspended"}


async def test_live_token_rejected_after_membership_disabled(
    client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    headers = await login_headers(client, world.cashier)
    assert (await client.get(ME, headers=headers)).status_code == 200

    await admin_db.execute(
        update(Membership)
        .where(Membership.id == world.cashier.membership_id)
        .values(status="disabled")
    )
    await admin_db.commit()

    response = await client.get(ME, headers=headers)
    assert response.status_code == 403
    assert response.json() == {"detail": "membership_disabled"}


async def test_missing_or_garbage_bearer_gives_401(client: httpx.AsyncClient, world: World) -> None:
    valid = create_access_token(
        user_id=world.cashier.user_id, tenant_id=world.tenant_a, role=Role.cashier
    )
    now = datetime.now(UTC)
    claims = {
        "sub": str(world.cashier.user_id),
        "tid": str(world.tenant_a),
        "role": "cashier",
        "iat": int(now.timestamp()),
    }
    expired = jwt.encode(
        {**claims, "exp": int((now - timedelta(minutes=1)).timestamp())},
        "test-secret-only-for-tests-0123456789abcdef",
        algorithm="HS256",
    )
    foreign_key = jwt.encode(
        {**claims, "exp": int((now + timedelta(minutes=5)).timestamp())},
        "otra-clave-que-no-es-la-del-servidor-0123456789",
        algorithm="HS256",
    )
    unknown_tenant = create_access_token(
        user_id=world.cashier.user_id, tenant_id=uuid.uuid4(), role=Role.cashier
    )
    not_a_member = create_access_token(
        user_id=world.cashier.user_id, tenant_id=world.tenant_b, role=Role.cashier
    )
    unknown_user = create_access_token(
        user_id=uuid.uuid4(), tenant_id=world.tenant_a, role=Role.owner
    )
    cases: list[dict[str, str]] = [
        {},
        {"Authorization": ""},
        {"Authorization": "Bearer"},
        {"Authorization": "Bearer "},
        {"Authorization": "Bearer basura"},
        {"Authorization": "Bearer a.b.c"},
        {"Authorization": "Basic dXNlcjpwYXNz"},
        {"Authorization": valid},  # sin el esquema
        {"Authorization": f"Token {valid}"},
        bearer(expired),
        bearer(foreign_key),
        bearer(unknown_tenant),
        bearer(not_a_member),
        bearer(unknown_user),
    ]
    for headers in cases:
        for path in (ME, USERS):
            response = await client.get(path, headers=headers)
            assert response.status_code == 401, (headers, path, response.text)
            assert response.headers["www-authenticate"] == "Bearer"

    # El esquema no distingue mayúsculas (RFC 7235).
    assert (await client.get(ME, headers={"Authorization": f"bearer {valid}"})).status_code == 200


def test_openapi_exposes_permission_enum(app: FastAPI) -> None:
    schemas = app.openapi()["components"]["schemas"]

    assert sorted(schemas["Permission"]["enum"]) == sorted(p.value for p in Permission)
    assert len(schemas["Permission"]["enum"]) == 10
    assert sorted(schemas["Role"]["enum"]) == ["admin", "cashier", "owner"]
    me = schemas["MeResponse"]["properties"]
    assert me["role"] == {"$ref": "#/components/schemas/Role"}
    assert me["permissions"]["items"] == {"$ref": "#/components/schemas/Permission"}


# --- Reglas adicionales ----------------------------------------------------------------------


async def test_live_token_rejected_after_user_deactivated(
    client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    headers = await login_headers(client, world.cashier)
    assert (await client.get(ME, headers=headers)).status_code == 200

    await admin_db.execute(
        update(User).where(User.id == world.cashier.user_id).values(is_active=False)
    )
    await admin_db.commit()

    response = await client.get(ME, headers=headers)
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


async def test_role_change_applies_on_next_request(
    client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    partner = await add_member(admin_db, world.tenant_a, "socio@a.com", Role.owner)
    await admin_db.commit()
    partner_headers = await login_headers(client, partner)  # el token dice "owner"
    assert (await client.get(USERS, headers=partner_headers)).status_code == 200

    response = await client.patch(
        f"{USERS}/{partner.membership_id}",
        json={"role": "cashier"},
        headers=headers_for(world.owner),
    )
    assert response.status_code == 200, response.text

    # Mismo token, siguiente petición: rige el rol de la base, no el del token.
    me = (await client.get(ME, headers=partner_headers)).json()
    assert me["role"] == "cashier"
    assert me["permissions"] == ["cash.own", "catalog.read", "sales.create"]
    response = await client.get(USERS, headers=partner_headers)
    assert response.status_code == 403
    assert response.json() == {"detail": "forbidden"}


async def test_forged_role_claim_is_ignored(client: httpx.AsyncClient, world: World) -> None:
    # Token bien firmado de un cajero que dice "owner": el rol sale de la membresía.
    headers = headers_for(world.cashier, role=Role.owner)

    assert (await client.get(USERS, headers=headers)).status_code == 403
    assert (await client.get(ME, headers=headers)).json()["role"] == "cashier"


async def test_owner_role_cannot_be_assigned_via_api(
    client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    headers = headers_for(world.owner)

    response = await client.post(
        USERS,
        json={"email": "jefa@a.com", "password": NEW_PASSWORD, "role": "owner"},
        headers=headers,
    )
    assert response.status_code == 422
    assert await count_users(admin_db, "jefa@a.com") == 0

    response = await client.patch(
        f"{USERS}/{world.cashier.membership_id}", json={"role": "owner"}, headers=headers
    )
    assert response.status_code == 422
    assert await membership_state(admin_db, world.cashier.membership_id) == ("cashier", "active")
    assert await audit_rows(admin_db) == []


async def test_patch_foreign_and_missing_membership_are_indistinguishable(
    client: httpx.AsyncClient, world: World
) -> None:
    headers = headers_for(world.owner)

    foreign = await client.patch(
        f"{USERS}/{world.owner_b.membership_id}", json={"role": "admin"}, headers=headers
    )
    missing = await client.patch(f"{USERS}/{uuid.uuid4()}", json={"role": "admin"}, headers=headers)

    assert foreign.status_code == missing.status_code == 404
    assert foreign.json() == missing.json() == {"detail": "membership_not_found"}


async def test_password_length_is_validated(
    client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    headers = headers_for(world.owner)
    for index, password in enumerate(("x" * 9, "x" * 129, "")):
        email = f"corta{index}@shop.com"
        response = await client.post(
            USERS,
            json={"email": email, "password": password, "role": "cashier"},
            headers=headers,
        )
        assert response.status_code == 422, password
        assert await count_users(admin_db, email) == 0

    for index, password in enumerate(("x" * 10, "x" * 128)):
        response = await client.post(
            USERS,
            json={"email": f"justa{index}@shop.com", "password": password, "role": "cashier"},
            headers=headers,
        )
        assert response.status_code == 201, response.text


async def test_invalid_email_is_rejected(client: httpx.AsyncClient, world: World) -> None:
    for email in ("sin-arroba", "", "a@b"):
        response = await client.post(
            USERS,
            json={"email": email, "password": NEW_PASSWORD, "role": "cashier"},
            headers=headers_for(world.owner),
        )
        assert response.status_code == 422, email


async def test_patch_updates_membership_and_writes_audit(
    client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    url = f"{USERS}/{world.cashier.membership_id}"
    headers = headers_for(world.owner)

    response = await client.patch(
        url, json={"role": "admin", "status": "disabled"}, headers=headers
    )

    assert response.status_code == 200, response.text
    expected = {**member_json(world.cashier, status="disabled"), "role": "admin"}
    assert response.json() == expected
    # Se lee de vuelta a través de RLS.
    assert expected in (await client.get(USERS, headers=headers)).json()
    rows = await audit_rows(admin_db)
    assert len(rows) == 1
    audit = rows[0]
    assert audit.action == "user.updated"
    assert audit.tenant_id == world.tenant_a
    assert audit.actor_user_id == world.owner.user_id
    assert audit.entity == "membership"
    assert audit.entity_id == str(world.cashier.membership_id)
    assert audit.data["role"] == {"old": "cashier", "new": "admin"}
    assert audit.data["status"] == {"old": "active", "new": "disabled"}

    # La membresía deshabilitada ya no sirve, ni siquiera con su token vigente.
    disabled = await client.get(ME, headers=headers_for(world.cashier))
    assert disabled.status_code == 403
    assert disabled.json() == {"detail": "membership_disabled"}

    # Un PATCH sin cambios no audita nada; reactivar sí, y solo con lo que cambió.
    assert (await client.patch(url, json={}, headers=headers)).status_code == 200
    assert (await client.patch(url, json={"role": "admin"}, headers=headers)).status_code == 200
    assert len(await audit_rows(admin_db)) == 1
    response = await client.patch(url, json={"status": "active"}, headers=headers)
    assert response.status_code == 200
    rows = await audit_rows(admin_db)
    assert len(rows) == 2
    assert rows[1].data == {"status": {"old": "disabled", "new": "active"}}
    assert (await client.get(ME, headers=headers_for(world.cashier))).status_code == 200


async def test_concurrent_demotions_keep_an_owner(
    client: httpx.AsyncClient, world: World, admin_db: AsyncSession
) -> None:
    partner = await add_member(admin_db, world.tenant_a, "socio@a.com", Role.owner)
    await admin_db.commit()

    # Cada dueño degrada al otro a la vez: sin candado, los dos verían dos dueños activos.
    first, second = await asyncio.gather(
        client.patch(
            f"{USERS}/{partner.membership_id}",
            json={"role": "admin"},
            headers=headers_for(world.owner),
        ),
        client.patch(
            f"{USERS}/{world.owner.membership_id}",
            json={"role": "admin"},
            headers=headers_for(partner),
        ),
    )

    statuses = sorted([first.status_code, second.status_code])
    # El perdedor recibe 409 (last_owner) o, si llegó tarde, 403 porque ya no es dueño.
    assert statuses in ([200, 403], [200, 409]), (first.text, second.text)
    active_owners = await admin_db.scalar(
        select(func.count())
        .select_from(Membership)
        .where(
            Membership.tenant_id == world.tenant_a,
            Membership.role == "owner",
            Membership.status == "active",
        )
    )
    await admin_db.commit()
    assert active_owners == 1


async def test_only_an_owner_can_change_an_owner_membership(world: World) -> None:
    async with tenant_session(tenant_id=world.tenant_a, user_id=world.admin.user_id) as session:
        with pytest.raises(service.OwnerChangeForbidden):
            await service.update_membership(
                session,
                tenant_id=world.tenant_a,
                actor_user_id=world.admin.user_id,
                actor_role=Role.admin,
                membership_id=world.owner.membership_id,
                role=Role.cashier,
                status=None,
            )


async def test_user_management_logs_do_not_leak_secrets(
    client: httpx.AsyncClient, world: World, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    token = create_access_token(
        user_id=world.owner.user_id, tenant_id=world.tenant_a, role=Role.owner
    )

    response = await client.post(
        USERS,
        json={"email": "secreta@shop.com", "password": NEW_PASSWORD, "role": "cashier"},
        headers=bearer(token),
    )
    assert response.status_code == 201
    await client.get(ME, headers=bearer("basura"))

    logged = "\n".join(record.getMessage() for record in caplog.records)
    assert "users.created" in logged
    assert NEW_PASSWORD not in logged
    assert "secreta@shop.com" not in logged
    assert token not in logged
