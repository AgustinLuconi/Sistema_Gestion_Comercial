"""CLI del operador: alta, suspensión y reactivación de comercios.

`main` es síncrona (usa `asyncio.run`, que no puede correr dentro de un event loop activo),
así que los tests async la ejecutan en un hilo: `await run_cli(...)`.
"""

import asyncio
import getpass
import logging
from collections.abc import AsyncIterator

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import cli
from app.core.audit import AuditLog
from app.core.security import verify_password
from app.main import create_app
from app.modules.identity.models import Membership, Tenant, User

PASSWORD = "clave-del-dueno-123"
LOGIN = "/api/v1/auth/login"
ME = "/api/v1/me"
CREATE = ["create-tenant", "--name", "Kiosco Sol", "--slug", "kiosco-sol"]


async def run_cli(*argv: str) -> int:
    return await asyncio.to_thread(cli.main, list(argv))


@pytest.fixture(autouse=True)
def fake_getpass(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Reemplaza `getpass.getpass`; devuelve la lista de prompts mostrados."""
    prompts: list[str] = []

    def fake(prompt: str = "Password: ", stream: object = None) -> str:
        prompts.append(prompt)
        return PASSWORD

    monkeypatch.setattr(getpass, "getpass", fake)
    return prompts


@pytest.fixture
async def client() -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=create_app(), client=("127.0.0.1", 123))
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def create_default(email: str = "duena@kiosco.com") -> int:
    return await run_cli(*CREATE, "--owner-email", email)


async def count(db: AsyncSession, model: type) -> int:
    return await db.scalar(select(func.count()).select_from(model)) or 0


async def audit_actions(db: AsyncSession) -> list[str]:
    rows = await db.scalars(select(AuditLog.action).order_by(AuditLog.id))
    return list(rows)


async def test_create_tenant_creates_tenant_owner_and_membership(admin_db: AsyncSession) -> None:
    assert await create_default("  Duena@Kiosco.COM ") == 0

    tenant = (await admin_db.execute(select(Tenant))).scalar_one()
    assert (tenant.name, tenant.slug, tenant.status) == ("Kiosco Sol", "kiosco-sol", "active")
    user = (await admin_db.execute(select(User))).scalar_one()
    assert user.email == "duena@kiosco.com"
    assert user.password_hash != PASSWORD
    assert verify_password(PASSWORD, user.password_hash)
    membership = (await admin_db.execute(select(Membership))).scalar_one()
    assert (membership.tenant_id, membership.user_id) == (tenant.id, user.id)
    assert (membership.role, membership.status) == ("owner", "active")


async def test_create_tenant_duplicate_slug_returns_2(
    admin_db: AsyncSession, capsys: pytest.CaptureFixture[str]
) -> None:
    assert await create_default() == 0
    capsys.readouterr()

    assert await run_cli(*CREATE, "--owner-email", "otra@kiosco.com") == 2

    assert "kiosco-sol" in capsys.readouterr().err
    assert await count(admin_db, Tenant) == 1
    assert await count(admin_db, User) == 1
    assert await count(admin_db, Membership) == 1
    assert await audit_actions(admin_db) == ["tenant.created"]


async def test_create_tenant_with_existing_owner_email_reuses_user_and_adds_membership(
    admin_db: AsyncSession, fake_getpass: list[str]
) -> None:
    assert await create_default() == 0
    original_hash = await admin_db.scalar(select(User.password_hash))
    fake_getpass.clear()

    code = await run_cli(
        "create-tenant",
        "--name",
        "Otro",
        "--slug",
        "otro-local",
        "--owner-email",
        "DUENA@kiosco.com",
    )

    assert code == 0
    assert fake_getpass == []  # usuario existente: no se pide contraseña
    admin_db.expire_all()
    assert await count(admin_db, User) == 1
    assert await admin_db.scalar(select(User.password_hash)) == original_hash
    roles = (await admin_db.execute(select(Tenant.slug, Membership.role).join(Membership))).all()
    assert sorted(tuple(r) for r in roles) == [("kiosco-sol", "owner"), ("otro-local", "owner")]


async def test_suspend_blocks_login_and_reactivate_restores_it(
    admin_db: AsyncSession, client: httpx.AsyncClient
) -> None:
    assert await create_default() == 0
    body = {"email": "duena@kiosco.com", "password": PASSWORD}
    first = await client.post(LOGIN, json=body)
    assert first.status_code == 200, first.text
    live = {"Authorization": f"Bearer {first.json()['access_token']}"}
    assert (await client.get(ME, headers=live)).status_code == 200

    assert await run_cli("suspend-tenant", "--slug", "kiosco-sol") == 0

    assert await admin_db.scalar(select(Tenant.status)) == "suspended"
    assert (await client.get(ME, headers=live)).status_code == 403
    assert (await client.post(LOGIN, json=body)).status_code == 403

    assert await run_cli("reactivate-tenant", "--slug", "kiosco-sol") == 0

    admin_db.expire_all()
    assert await admin_db.scalar(select(Tenant.status)) == "active"
    assert (await client.post(LOGIN, json=body)).status_code == 200
    assert (await client.get(ME, headers=live)).status_code == 200


async def test_cli_actions_are_audited(admin_db: AsyncSession) -> None:
    assert await create_default() == 0
    assert await run_cli("suspend-tenant", "--slug", "kiosco-sol") == 0
    assert await run_cli("reactivate-tenant", "--slug", "kiosco-sol") == 0

    tenant_id = await admin_db.scalar(select(Tenant.id))
    rows = (await admin_db.execute(select(AuditLog).order_by(AuditLog.id))).scalars().all()
    assert [r.action for r in rows] == ["tenant.created", "tenant.suspended", "tenant.reactivated"]
    for row in rows:
        assert row.actor_user_id is None
        assert row.tenant_id == tenant_id
        assert row.entity == "tenant"
        assert row.entity_id == str(tenant_id)
    assert PASSWORD not in str([r.data for r in rows])


async def test_list_tenants_shows_all_tenants(
    capsys: pytest.CaptureFixture[str],
) -> None:
    assert await create_default() == 0
    assert (
        await run_cli(
            "create-tenant",
            "--name",
            "Libreria Luna",
            "--slug",
            "libreria-luna",
            "--owner-email",
            "luna@libreria.com",
        )
        == 0
    )
    assert await run_cli("suspend-tenant", "--slug", "libreria-luna") == 0
    capsys.readouterr()

    assert await run_cli("list-tenants") == 0

    lines = capsys.readouterr().out.strip().splitlines()
    assert len(lines) == 2
    by_slug = {line.split()[0]: line for line in lines}
    assert "Kiosco Sol" in by_slug["kiosco-sol"] and by_slug["kiosco-sol"].endswith("active")
    assert "Libreria Luna" in by_slug["libreria-luna"]
    assert by_slug["libreria-luna"].endswith("suspended")
    assert "@" not in "".join(lines)


@pytest.mark.parametrize(
    "args",
    [
        ["--name", "X", "--slug", "AB", "--owner-email", "a@b.com"],
        ["--name", "X", "--slug", "con espacio", "--owner-email", "a@b.com"],
        ["--name", "X", "--slug", "a" * 41, "--owner-email", "a@b.com"],
        ["--name", "X", "--slug", "valido-1", "--owner-email", "no-es-email"],
        ["--name", "   ", "--slug", "valido-1", "--owner-email", "a@b.com"],
    ],
)
async def test_create_tenant_invalid_input_returns_2_and_writes_nothing(
    args: list[str], admin_db: AsyncSession, capsys: pytest.CaptureFixture[str]
) -> None:
    assert await run_cli("create-tenant", *args) == 2

    assert capsys.readouterr().err.strip() != ""
    assert await count(admin_db, Tenant) == 0
    assert await count(admin_db, User) == 0
    assert await count(admin_db, AuditLog) == 0


@pytest.mark.parametrize("password", ["corta", "x" * 129])
async def test_create_tenant_password_policy_returns_2_and_writes_nothing(
    password: str, admin_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(getpass, "getpass", lambda *a, **k: password)

    assert await create_default() == 2

    assert await count(admin_db, Tenant) == 0
    assert await count(admin_db, User) == 0
    assert await count(admin_db, Membership) == 0
    assert await count(admin_db, AuditLog) == 0


async def test_create_tenant_password_mismatch_returns_2(
    admin_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    answers = iter([PASSWORD, "otra-clave-distinta"])
    monkeypatch.setattr(getpass, "getpass", lambda *a, **k: next(answers))

    assert await create_default() == 2

    assert await count(admin_db, Tenant) == 0


async def test_create_tenant_password_stdin(
    admin_db: AsyncSession, monkeypatch: pytest.MonkeyPatch, fake_getpass: list[str]
) -> None:
    import io

    monkeypatch.setattr("sys.stdin", io.StringIO("clave-desde-stdin-1\n"))

    assert await run_cli(*CREATE, "--owner-email", "a@b.com", "--password-stdin") == 0

    assert fake_getpass == []
    stored = await admin_db.scalar(select(User.password_hash))
    assert stored is not None and verify_password("clave-desde-stdin-1", stored)


async def test_password_is_never_printed_or_logged(
    capsys: pytest.CaptureFixture[str], caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    assert await create_default() == 0
    assert await run_cli("list-tenants") == 0
    assert await run_cli("suspend-tenant", "--slug", "kiosco-sol") == 0
    assert await run_cli("reactivate-tenant", "--slug", "kiosco-sol") == 0
    assert await run_cli(*CREATE, "--owner-email", "x@y.com") == 2  # duplicado

    captured = capsys.readouterr()
    assert PASSWORD not in captured.out + captured.err
    assert PASSWORD not in caplog.text
    assert "$argon2" not in captured.out + captured.err + caplog.text
    assert "duena@kiosco.com" not in caplog.text


@pytest.mark.parametrize("command", ["suspend-tenant", "reactivate-tenant"])
async def test_unknown_slug_returns_2(
    command: str, admin_db: AsyncSession, capsys: pytest.CaptureFixture[str]
) -> None:
    assert await run_cli(command, "--slug", "no-existe") == 2

    assert "no-existe" in capsys.readouterr().err
    assert await count(admin_db, AuditLog) == 0


async def test_repeated_suspend_and_reactivate_are_noops_without_extra_audit(
    admin_db: AsyncSession, capsys: pytest.CaptureFixture[str]
) -> None:
    assert await create_default() == 0
    capsys.readouterr()

    assert await run_cli("reactivate-tenant", "--slug", "kiosco-sol") == 0  # ya activo
    assert "ya estaba activo" in capsys.readouterr().out
    assert await run_cli("suspend-tenant", "--slug", "kiosco-sol") == 0
    capsys.readouterr()
    assert await run_cli("suspend-tenant", "--slug", "kiosco-sol") == 0  # ya suspendido
    assert "ya estaba suspendido" in capsys.readouterr().out

    assert await audit_actions(admin_db) == ["tenant.created", "tenant.suspended"]
    assert await admin_db.scalar(select(Tenant.status)) == "suspended"


async def test_usage_error_returns_2() -> None:
    assert await run_cli() == 2
    assert await run_cli("create-tenant", "--name", "X") == 2
