import asyncio
import contextlib
import logging
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from http.cookies import Morsel, SimpleCookie

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.permissions import Role
from app.core.security import decode_access_token, hash_password, hash_refresh_token
from app.main import create_app
from app.modules.identity import router, service
from app.modules.identity.models import LoginAttempt, Membership, RefreshToken, Tenant, User

PASSWORD = "clave-correcta-123"
PASSWORD_HASH = hash_password(PASSWORD)
CSRF = {"X-Requested-By": "sistema-comercial"}
LOGIN = "/api/v1/auth/login"
REFRESH = "/api/v1/auth/refresh"
LOGOUT = "/api/v1/auth/logout"


class Clock:
    """Reemplaza `service.utcnow`: el tiempo solo avanza cuando el test lo pide."""

    def __init__(self) -> None:
        self.now = datetime.now(UTC).replace(microsecond=0)

    def __call__(self) -> datetime:
        return self.now

    def advance(self, **delta: float) -> None:
        self.now += timedelta(**delta)


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Clock:
    fake = Clock()
    monkeypatch.setattr(service, "utcnow", fake)
    return fake


@pytest.fixture
def app() -> FastAPI:
    return create_app()


def _client(app: FastAPI, ip: str = "127.0.0.1") -> httpx.AsyncClient:
    transport = httpx.ASGITransport(app=app, client=(ip, 123))
    return httpx.AsyncClient(transport=transport, base_url="http://test")


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async with _client(app) as c:
        yield c


@pytest.fixture
def verify_calls(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Cuenta las llamadas a `verify_password` (y guarda el hash recibido) sin cambiar su efecto."""
    calls: list[str] = []
    real = service.verify_password

    def counting(plain: str, hashed: str) -> bool:
        calls.append(hashed)
        return real(plain, hashed)

    monkeypatch.setattr(service, "verify_password", counting)
    return calls


async def make_tenant(db: AsyncSession, name: str, slug: str, status: str = "active") -> uuid.UUID:
    tenant = Tenant(name=name, slug=slug, status=status)
    db.add(tenant)
    await db.flush()
    return tenant.id


async def make_user(db: AsyncSession, email: str) -> uuid.UUID:
    user = User(email=email, password_hash=PASSWORD_HASH)
    db.add(user)
    await db.flush()
    return user.id


async def make_member(
    db: AsyncSession,
    email: str,
    tenants: list[uuid.UUID],
    role: str = "owner",
    status: str = "active",
) -> uuid.UUID:
    user_id = await make_user(db, email)
    for tenant_id in tenants:
        db.add(Membership(tenant_id=tenant_id, user_id=user_id, role=role, status=status))
    await db.commit()
    return user_id


async def login(
    client: httpx.AsyncClient,
    email: str,
    password: str = PASSWORD,
    tenant_id: uuid.UUID | None = None,
) -> httpx.Response:
    body: dict[str, str] = {"email": email, "password": password}
    if tenant_id is not None:
        body["tenant_id"] = str(tenant_id)
    return await client.post(LOGIN, json=body)


async def refresh(client: httpx.AsyncClient, token: str, *, csrf: bool = True) -> httpx.Response:
    # Cookie explícita: un encabezado Cookie propio tiene prioridad sobre el jar del cliente,
    # así cada llamada presenta exactamente el token que el test elige.
    headers = {"Cookie": f"refresh_token={token}", **(CSRF if csrf else {})}
    return await client.post(REFRESH, headers=headers)


def refresh_cookie(response: httpx.Response) -> Morsel[str]:
    headers = response.headers.get_list("set-cookie")
    assert len(headers) == 1, headers
    jar: SimpleCookie = SimpleCookie()
    jar.load(headers[0])
    return jar["refresh_token"]


async def login_token(client: httpx.AsyncClient, email: str) -> str:
    response = await login(client, email)
    assert response.status_code == 200, response.text
    return refresh_cookie(response).value


async def family_rows(db: AsyncSession, token: str) -> list[tuple[datetime | None, ...]]:
    """(rotated_at, revoked_at) de toda la familia del token, de la más vieja a la más nueva."""
    family = select(RefreshToken.family_id).where(
        RefreshToken.token_hash == hash_refresh_token(token)
    )
    rows = await db.execute(
        select(RefreshToken.rotated_at, RefreshToken.revoked_at)
        .where(RefreshToken.family_id == family.scalar_subquery())
        .order_by(RefreshToken.created_at, RefreshToken.rotated_at.nulls_last())
    )
    return [tuple(row) for row in rows]


async def test_login_issues_access_token_and_httponly_refresh_cookie(
    client: httpx.AsyncClient, admin_db: AsyncSession
) -> None:
    tenant = await make_tenant(admin_db, "Almacén Ana", "almacen-ana")
    user = await make_member(admin_db, "ana@shop.com", [tenant], role="owner")

    response = await login(client, "ana@shop.com")

    assert response.status_code == 200, response.text
    body = response.json()
    claims = decode_access_token(body["access_token"])
    assert (claims.user_id, claims.tenant_id, claims.role) == (user, tenant, Role.owner)
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == 15 * 60
    assert body["memberships"] == [
        {"tenant_id": str(tenant), "tenant_name": "Almacén Ana", "role": "owner"}
    ]

    cookie = refresh_cookie(response)
    assert cookie["httponly"] is True
    assert cookie["samesite"].lower() == "strict"
    assert cookie["path"] == "/api/v1/auth"
    assert cookie["max-age"] == str(30 * 24 * 60 * 60)
    assert bool(cookie["secure"]) is get_settings().cookie_secure

    # En la base solo queda el hash SHA-256 del refresh token, nunca el valor de la cookie.
    stored = (await admin_db.scalars(select(RefreshToken.token_hash))).all()
    assert stored == [hash_refresh_token(cookie.value)]
    assert cookie.value not in stored

    assert await admin_db.scalar(select(User.last_login_at).where(User.id == user)) is not None
    attempts = (await admin_db.execute(select(LoginAttempt.email, LoginAttempt.succeeded))).all()
    assert [tuple(row) for row in attempts] == [("ana@shop.com", True)]


async def test_login_normalizes_email(client: httpx.AsyncClient, admin_db: AsyncSession) -> None:
    tenant = await make_tenant(admin_db, "Almacén Ana", "almacen-ana")
    user = await make_member(admin_db, "ana@shop.com", [tenant])

    response = await login(client, "  ANA@Shop.COM ")

    assert response.status_code == 200, response.text
    assert decode_access_token(response.json()["access_token"]).user_id == user
    emails = (await admin_db.scalars(select(LoginAttempt.email))).all()
    assert emails == ["ana@shop.com"]


async def test_unknown_email_and_wrong_password_are_indistinguishable(
    client: httpx.AsyncClient, admin_db: AsyncSession, verify_calls: list[str]
) -> None:
    tenant = await make_tenant(admin_db, "Almacén Ana", "almacen-ana")
    await make_member(admin_db, "ana@shop.com", [tenant])

    unknown = await login(client, "nadie@shop.com")
    wrong = await login(client, "ana@shop.com", "otra-clave-cualquiera")

    assert unknown.status_code == wrong.status_code == 401
    assert unknown.json() == wrong.json() == {"detail": "invalid_credentials"}
    assert "set-cookie" not in unknown.headers and "set-cookie" not in wrong.headers
    # Mismo trabajo en ambos casos: el email inexistente también verifica contra un hash
    # Argon2id válido (de relleno), así el tiempo de respuesta no revela si el email existe.
    assert len(verify_calls) == 2
    assert all(hashed.startswith("$argon2id$") for hashed in verify_calls)
    assert verify_calls[0] != PASSWORD_HASH
    assert verify_calls[1] == PASSWORD_HASH


async def test_password_over_128_chars_rejected_with_422(
    client: httpx.AsyncClient, admin_db: AsyncSession, verify_calls: list[str]
) -> None:
    tenant = await make_tenant(admin_db, "Almacén Ana", "almacen-ana")
    await make_member(admin_db, "ana@shop.com", [tenant])

    too_long = await login(client, "ana@shop.com", "x" * 129)

    assert too_long.status_code == 422
    assert verify_calls == [], "no debe hashear una contraseña que el esquema rechaza"

    # Control: en el límite (128) sí se verifica, así que el contador observa la ruta real.
    at_limit = await login(client, "ana@shop.com", "x" * 128)
    assert at_limit.status_code == 401
    assert len(verify_calls) == 1


async def test_sixth_attempt_is_throttled(
    app: FastAPI, client: httpx.AsyncClient, admin_db: AsyncSession, clock: Clock
) -> None:
    tenant = await make_tenant(admin_db, "Almacén Ana", "almacen-ana")
    await make_member(admin_db, "ana@shop.com", [tenant])

    # Variantes del mismo email: cuentan para la misma clave (email normalizado, ip).
    for email in ["ana@shop.com", " ANA@shop.com", "Ana@Shop.Com ", "ana@SHOP.COM", "ana@shop.com"]:
        failed = await login(client, email, "clave-equivocada")
        assert failed.status_code == 401

    throttled = await login(client, "ana@shop.com")
    assert throttled.status_code == 429
    assert throttled.json() == {"detail": "too_many_attempts"}
    assert "set-cookie" not in throttled.headers

    # La clave incluye la ip: otro origen no queda bloqueado por los fallos de este.
    async with _client(app, ip="10.0.0.2") as other:
        assert (await login(other, "ana@shop.com")).status_code == 200

    # Una ráfaga simultánea tampoco pasa del límite: el conteo y el registro del fallo se
    # serializan por clave, así que de 7 intentos a la vez solo 5 llegan a verificarse.
    async with _client(app, ip="10.0.0.3") as burst:
        responses = await asyncio.gather(
            *(login(burst, "ana@shop.com", "clave-equivocada") for _ in range(7))
        )
    assert sorted(r.status_code for r in responses) == [401] * 5 + [429] * 2

    # La ventana es de 15 minutos.
    clock.advance(minutes=14)
    assert (await login(client, "ana@shop.com")).status_code == 429
    clock.advance(minutes=1, seconds=1)
    assert (await login(client, "ana@shop.com")).status_code == 200


@pytest.mark.parametrize(
    "stored_hash",
    [
        "",
        "x",
        "$2b$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW",
        # Prefijo Argon2id correcto con el hash en base64 inválido: pwdlib lanza al verificar.
        PASSWORD_HASH.rsplit("$", 1)[0] + "$!!!!",
    ],
    ids=["empty", "garbage", "bcrypt", "invalid-argon2id"],
)
async def test_corrupt_stored_hash_fails_like_wrong_password(
    client: httpx.AsyncClient,
    admin_db: AsyncSession,
    caplog: pytest.LogCaptureFixture,
    stored_hash: str,
) -> None:
    tenant = await make_tenant(admin_db, "Almacén Ana", "almacen-ana")
    await make_member(admin_db, "ana@shop.com", [tenant])
    broken = await make_member(admin_db, "rota@shop.com", [tenant])
    await admin_db.execute(update(User).where(User.id == broken).values(password_hash=stored_hash))
    await admin_db.commit()
    caplog.set_level(logging.INFO)

    wrong = await login(client, "ana@shop.com", "clave-equivocada")
    for _ in range(5):
        response = await login(client, "rota@shop.com")
        # Mismo 401 que una contraseña errónea: ni 500 ni otra señal de que la cuenta existe.
        assert response.status_code == wrong.status_code == 401
        assert response.json() == wrong.json() == {"detail": "invalid_credentials"}

    attempts = (
        await admin_db.scalars(
            select(LoginAttempt.succeeded).where(LoginAttempt.email == "rota@shop.com")
        )
    ).all()
    assert attempts == [False] * 5, "cada intento queda registrado como fallo"
    assert (await login(client, "rota@shop.com")).status_code == 429

    corrupt_logs = [
        record.getMessage()
        for record in caplog.records
        if "auth.corrupt_password_hash" in record.getMessage()
    ]
    assert corrupt_logs and all(f"user_id={broken}" in message for message in corrupt_logs)
    for record in caplog.records:
        assert "rota@shop.com" not in record.getMessage()
        if stored_hash:
            assert stored_hash not in record.getMessage()


async def test_multiple_memberships_require_tenant_selection(
    client: httpx.AsyncClient, admin_db: AsyncSession
) -> None:
    tenant_a = await make_tenant(admin_db, "Comercio A", "comercio-a")
    tenant_b = await make_tenant(admin_db, "Comercio B", "comercio-b")
    tenant_c = await make_tenant(admin_db, "Comercio C", "comercio-c")
    user = await make_user(admin_db, "dora@shop.com")
    admin_db.add_all(
        [
            Membership(tenant_id=tenant_b, user_id=user, role="cashier"),
            Membership(tenant_id=tenant_a, user_id=user, role="admin"),
        ]
    )
    await make_member(admin_db, "otro@shop.com", [tenant_c])

    choose = await login(client, "dora@shop.com")
    assert choose.status_code == 200
    assert choose.json() == {
        "access_token": None,
        "token_type": "bearer",
        "expires_in": 0,
        "memberships": [
            {"tenant_id": str(tenant_a), "tenant_name": "Comercio A", "role": "admin"},
            {"tenant_id": str(tenant_b), "tenant_name": "Comercio B", "role": "cashier"},
        ],
    }
    assert "set-cookie" not in choose.headers

    chosen = await login(client, "dora@shop.com", tenant_id=tenant_b)
    assert chosen.status_code == 200
    claims = decode_access_token(chosen.json()["access_token"])
    assert (claims.user_id, claims.tenant_id, claims.role) == (user, tenant_b, Role.cashier)
    assert refresh_cookie(chosen).value

    for foreign in (tenant_c, uuid.uuid4()):
        denied = await login(client, "dora@shop.com", tenant_id=foreign)
        assert denied.status_code == 403
        assert denied.json() == {"detail": "forbidden"}
        assert "set-cookie" not in denied.headers

    tokens = (await admin_db.scalars(select(RefreshToken.tenant_id))).all()
    assert tokens == [tenant_b], "solo la selección válida emite sesión"


async def test_suspended_tenant_and_disabled_membership_cannot_login(
    client: httpx.AsyncClient, admin_db: AsyncSession
) -> None:
    active = await make_tenant(admin_db, "Comercio Activo", "comercio-activo")
    suspended = await make_tenant(
        admin_db, "Comercio Suspendido", "comercio-suspendido", status="suspended"
    )
    suspended_later = await make_tenant(admin_db, "Comercio Tardío", "comercio-tardio")
    await make_member(admin_db, "sus@shop.com", [suspended])
    await make_member(admin_db, "dis@shop.com", [active], status="disabled")
    mixed = await make_member(admin_db, "mix@shop.com", [active, suspended])
    await make_member(admin_db, "ana@shop.com", [suspended_later])

    for tenant_id in (None, suspended):
        response = await login(client, "sus@shop.com", tenant_id=tenant_id)
        assert response.status_code == 403
        assert response.json() == {"detail": "tenant_suspended"}

    for tenant_id in (None, active):
        response = await login(client, "dis@shop.com", tenant_id=tenant_id)
        assert response.status_code == 403
        assert response.json() == {"detail": "membership_disabled"}

    # Las membresías de comercios suspendidos no se ofrecen: queda una sola y entra directo.
    response = await login(client, "mix@shop.com")
    assert response.status_code == 200
    assert [m["tenant_id"] for m in response.json()["memberships"]] == [str(active)]
    claims = decode_access_token(response.json()["access_token"])
    assert (claims.user_id, claims.tenant_id) == (mixed, active)
    response = await login(client, "mix@shop.com", tenant_id=suspended)
    assert response.status_code == 403
    assert response.json() == {"detail": "tenant_suspended"}

    # Una sesión abierta antes de la suspensión no puede renovarse después.
    token = await login_token(client, "ana@shop.com")
    await admin_db.execute(
        update(Tenant).where(Tenant.id == suspended_later).values(status="suspended")
    )
    await admin_db.commit()
    renewed = await refresh(client, token)
    assert renewed.status_code == 401
    assert renewed.json() == {"detail": "invalid_refresh"}
    assert all(revoked is not None for _, revoked in await family_rows(admin_db, token))
    assert (await login(client, "ana@shop.com")).json() == {"detail": "tenant_suspended"}


async def test_refresh_requires_csrf_header(
    client: httpx.AsyncClient, admin_db: AsyncSession
) -> None:
    tenant = await make_tenant(admin_db, "Almacén Ana", "almacen-ana")
    await make_member(admin_db, "ana@shop.com", [tenant])
    token = await login_token(client, "ana@shop.com")

    missing = await refresh(client, token, csrf=False)
    assert missing.status_code == 403
    assert missing.json() == {"detail": "csrf_header_required"}
    wrong = await client.post(
        REFRESH,
        headers={"Cookie": f"refresh_token={token}", "X-Requested-By": "otro-sitio"},
    )
    assert wrong.status_code == 403
    logout = await client.post(LOGOUT, headers={"Cookie": f"refresh_token={token}"})
    assert logout.status_code == 403

    # Los intentos rechazados no consumieron ni revocaron el token.
    assert (await refresh(client, token)).status_code == 200


async def test_refresh_rotates_token(
    client: httpx.AsyncClient, admin_db: AsyncSession, clock: Clock
) -> None:
    tenant = await make_tenant(admin_db, "Almacén Ana", "almacen-ana")
    user = await make_member(admin_db, "ana@shop.com", [tenant], role="admin")
    old = await login_token(client, "ana@shop.com")

    response = await refresh(client, old)

    assert response.status_code == 200, response.text
    body = response.json()
    claims = decode_access_token(body["access_token"])
    assert (claims.user_id, claims.tenant_id, claims.role) == (user, tenant, Role.admin)
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == 15 * 60
    cookie = refresh_cookie(response)
    new = cookie.value
    assert new != old
    assert cookie["httponly"] is True
    assert cookie["path"] == "/api/v1/auth"
    assert await family_rows(admin_db, new) == [(clock.now, None), (None, None)]

    # El token nuevo vence a los 30 días.
    clock.advance(days=30, seconds=1)
    assert (await refresh(client, new)).status_code == 401

    # El viejo ya fue rotado: fuera de la ventana de gracia no sirve.
    reused = await refresh(client, old)
    assert reused.status_code == 401
    assert reused.json() == {"detail": "invalid_refresh"}
    assert (await refresh(client, "token-inventado")).status_code == 401


async def test_reuse_outside_grace_revokes_family(
    client: httpx.AsyncClient, admin_db: AsyncSession, clock: Clock
) -> None:
    tenant = await make_tenant(admin_db, "Almacén Ana", "almacen-ana")
    await make_member(admin_db, "ana@shop.com", [tenant])
    other_device = await login_token(client, "ana@shop.com")
    old = await login_token(client, "ana@shop.com")
    new = refresh_cookie(await refresh(client, old)).value

    clock.advance(seconds=11)
    assert (await refresh(client, old)).status_code == 401

    assert (await refresh(client, new)).status_code == 401, "la familia debe quedar revocada"
    assert all(revoked is not None for _, revoked in await family_rows(admin_db, new))
    # Solo esa familia: la sesión de otro dispositivo del mismo usuario sigue viva.
    assert (await refresh(client, other_device)).status_code == 200


async def test_concurrent_refresh_within_grace_does_not_kill_session(
    client: httpx.AsyncClient,
    admin_db: AsyncSession,
    clock: Clock,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    tenant = await make_tenant(admin_db, "Almacén Ana", "almacen-ana")
    await make_member(admin_db, "ana@shop.com", [tenant])
    old = await login_token(client, "ana@shop.com")

    # Punto de encuentro justo antes de emitir el hijo (ya leída la fila del token): sin
    # atomicidad, ambas peticiones llegan aquí con el token sin rotar y las dos emiten un hijo.
    # Con el candado de fila, la segunda espera en la lectura y la primera sigue sola al
    # agotarse la espera.
    real_active_role = service.active_role
    arrived: list[None] = []
    both_arrived = asyncio.Event()

    async def rendezvous(session: AsyncSession, user_id: uuid.UUID, tenant_id: uuid.UUID) -> Role:
        arrived.append(None)
        if len(arrived) == 2:
            both_arrived.set()
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(both_arrived.wait(), timeout=0.5)
        return await real_active_role(session, user_id, tenant_id)

    monkeypatch.setattr(service, "active_role", rendezvous)

    # Dos pestañas presentan el mismo token a la vez: solo una puede obtener un hijo válido.
    first, second = await asyncio.gather(refresh(client, old), refresh(client, old))
    assert sorted([first.status_code, second.status_code]) == [200, 401]
    winner = first if first.status_code == 200 else second
    new = refresh_cookie(winner).value
    assert len(await family_rows(admin_db, old)) == 2, "un solo hijo"

    clock.advance(seconds=3)
    late = await refresh(client, old)
    assert late.status_code == 401
    assert "set-cookie" not in late.headers, "borrar la cookie cerraría la sesión de la otra"

    assert (await refresh(client, new)).status_code == 200
    assert all(revoked is None for _, revoked in await family_rows(admin_db, old))


async def test_logout_revokes_refresh_token(
    client: httpx.AsyncClient, admin_db: AsyncSession
) -> None:
    tenant = await make_tenant(admin_db, "Almacén Ana", "almacen-ana")
    await make_member(admin_db, "ana@shop.com", [tenant])
    token = await login_token(client, "ana@shop.com")

    response = await client.post(LOGOUT, headers={"Cookie": f"refresh_token={token}", **CSRF})

    assert response.status_code == 204
    cleared = refresh_cookie(response)
    assert cleared.value == ""
    assert cleared["max-age"] == "0"
    assert cleared["path"] == "/api/v1/auth"
    assert (await refresh(client, token)).status_code == 401
    assert all(revoked is not None for _, revoked in await family_rows(admin_db, token))

    # Sin cookie también responde 204: cerrar sesión es idempotente.
    client.cookies.clear()
    assert (await client.post(LOGOUT, headers=CSRF)).status_code == 204


async def test_logout_during_refresh_leaves_no_live_token(
    client: httpx.AsyncClient, admin_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    tenant = await make_tenant(admin_db, "Almacén Ana", "almacen-ana")
    await make_member(admin_db, "ana@shop.com", [tenant])
    token = await login_token(client, "ana@shop.com")

    # La rotación se detiene a mitad de camino (fila del token ya leída, hijo aún sin
    # insertar) y en ese momento llega el logout de otra pestaña con el mismo token.
    real_active_role = service.active_role
    rotating = asyncio.Event()

    async def paused(session: AsyncSession, user_id: uuid.UUID, tenant_id: uuid.UUID) -> Role:
        rotating.set()
        await asyncio.sleep(0.5)  # da tiempo a que el logout lance su UPDATE
        return await real_active_role(session, user_id, tenant_id)

    monkeypatch.setattr(service, "active_role", paused)

    async def logout_mid_rotation() -> httpx.Response:
        await rotating.wait()
        return await client.post(LOGOUT, headers={"Cookie": f"refresh_token={token}", **CSRF})

    rotation, logout = await asyncio.gather(refresh(client, token), logout_mid_rotation())
    monkeypatch.setattr(service, "active_role", real_active_role)

    assert rotation.status_code == 200
    assert logout.status_code == 204
    child = refresh_cookie(rotation).value
    # Tras el logout no puede quedar ningún token vivo de la familia, tampoco el hijo.
    assert (await refresh(client, child)).status_code == 401
    rows = await family_rows(admin_db, token)
    assert len(rows) == 2
    assert all(revoked is not None for _, revoked in rows)


async def test_login_logs_do_not_contain_password_or_full_email(
    client: httpx.AsyncClient, admin_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    tenant = await make_tenant(admin_db, "Almacén Ana", "almacen-ana")
    await make_member(admin_db, "ana@shop.com", [tenant])
    wrong_password = "contraseña-equivocada-xyz"
    caplog.set_level(logging.DEBUG)

    failed = await login(client, " ANA@Shop.com ", wrong_password)
    succeeded = await login(client, "ana@shop.com")

    assert failed.status_code == 401
    assert succeeded.status_code == 200
    secrets = [
        wrong_password,
        PASSWORD,
        succeeded.json()["access_token"],
        refresh_cookie(succeeded).value,
    ]
    texts = [record.getMessage() + repr(vars(record)) for record in caplog.records]
    for text in texts:
        assert "ana@shop.com" not in text.lower()
        for secret in secrets:
            assert secret not in text

    def auth_logs(event: str) -> list[str]:
        return [
            record.getMessage()
            for record in caplog.records
            if record.name == service.__name__ and event in record.getMessage()
        ]

    assert any("a***@shop.com" in message for message in auth_logs("login_failed"))
    assert auth_logs("login_succeeded"), "el login exitoso también se registra"


def test_error_mapping_accepts_subclasses() -> None:
    """Una subclase de un error conocido se traduce como su base, no con un KeyError (500)."""

    class ExpiredCredentials(service.InvalidCredentials):
        pass

    class MembershipGone(service.MembershipNotFound):
        pass

    auth_error = router._http_error(ExpiredCredentials())
    user_error = router._user_http_error(MembershipGone())
    assert (auth_error.status_code, auth_error.detail) == (401, "invalid_credentials")
    assert (user_error.status_code, user_error.detail) == (404, "membership_not_found")


def test_error_mapping_without_entry_fails_explicitly() -> None:
    """Un error sin mapeo falla con un mensaje claro, no con StopIteration en la corrutina."""

    class UnmappedAuthError(service.AuthError):
        pass

    class UnmappedUserError(service.UserManagementError):
        pass

    with pytest.raises(LookupError, match="UnmappedAuthError"):
        router._http_error(UnmappedAuthError())
    with pytest.raises(LookupError, match="UnmappedUserError"):
        router._user_http_error(UnmappedUserError())
