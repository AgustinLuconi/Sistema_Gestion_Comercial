"""Unit of Work: una transacción con contexto de RLS que solo se confirma con `commit()`."""

import uuid
from collections.abc import AsyncIterator

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select, text
from sqlalchemy.exc import InvalidRequestError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditLog, write_audit
from app.core.permissions import Role
from app.core.uow import UnitOfWork, unit_of_work
from app.modules.identity.deps import UowDep
from tests.factories import add_member, add_tenant, bearer

USER = uuid.uuid4()


@pytest.fixture
async def tenant_id(admin_db: AsyncSession) -> uuid.UUID:
    tenant = await add_tenant(admin_db, "comercio-uow", "Comercio UoW")
    await admin_db.commit()
    return tenant


async def _audit(uow: UnitOfWork, action: str = "probe.created") -> None:
    await write_audit(
        uow.session,
        tenant_id=uow.tenant_id,
        actor_user_id=uow.user_id,
        action=action,
        entity="probe",
        entity_id="1",
    )


async def _audit_count(admin_db: AsyncSession) -> int:
    count = await admin_db.scalar(select(func.count()).select_from(AuditLog))
    await admin_db.commit()
    return count or 0


async def test_without_commit_nothing_is_persisted(
    admin_db: AsyncSession, tenant_id: uuid.UUID
) -> None:
    async with unit_of_work(tenant_id=tenant_id, user_id=USER) as uow:
        await _audit(uow)
        # Dentro de la transacción la fila existe.
        assert await uow.session.scalar(select(func.count()).select_from(AuditLog)) == 1

    assert await _audit_count(admin_db) == 0


async def test_commit_persists(admin_db: AsyncSession, tenant_id: uuid.UUID) -> None:
    async with unit_of_work(tenant_id=tenant_id, user_id=USER) as uow:
        await _audit(uow)
        await uow.commit()

    assert await _audit_count(admin_db) == 1


async def test_error_inside_block_rolls_back_and_propagates(
    admin_db: AsyncSession, tenant_id: uuid.UUID
) -> None:
    with pytest.raises(LookupError):
        async with unit_of_work(tenant_id=tenant_id, user_id=USER) as uow:
            await _audit(uow)
            raise LookupError

    assert await _audit_count(admin_db) == 0


async def test_leaving_without_commit_closes_the_unit(tenant_id: uuid.UUID) -> None:
    """Sin commit, la unidad también queda cerrada: una referencia que escape no sigue usándola."""
    async with unit_of_work(tenant_id=tenant_id, user_id=USER) as uow:
        session = uow.session
        await _audit(uow)

    with pytest.raises(RuntimeError):
        _ = uow.session
    with pytest.raises(RuntimeError):
        await uow.commit()
    with pytest.raises(RuntimeError):
        await session.execute(text("select 1"))
    await session.close()


async def test_rollback_failure_does_not_hide_the_original_error(
    admin_db: AsyncSession, tenant_id: uuid.UUID, caplog: pytest.LogCaptureFixture
) -> None:
    async def broken_rollback() -> None:
        raise ConnectionError("rollback")

    with pytest.raises(LookupError):
        async with unit_of_work(tenant_id=tenant_id, user_id=USER) as uow:
            await _audit(uow)
            # Solo el rollback explícito de `unit_of_work` falla; el de `tenant_session` revierte.
            uow.session.rollback = broken_rollback  # type: ignore[method-assign]
            raise LookupError

    assert "uow.rollback_failed" in caplog.text
    assert await _audit_count(admin_db) == 0


async def test_session_has_tenant_and_user_context(tenant_id: uuid.UUID) -> None:
    async with unit_of_work(tenant_id=tenant_id, user_id=USER) as uow:
        tenant = await uow.session.scalar(text("select current_setting('app.tenant_id', true)"))
        user = await uow.session.scalar(text("select current_setting('app.user_id', true)"))

    assert uow.tenant_id == tenant_id
    assert uow.user_id == USER
    assert tenant == str(tenant_id)
    assert user == str(USER)


def _late_row(tenant_id: uuid.UUID) -> AuditLog:
    return AuditLog(
        tenant_id=tenant_id,
        actor_user_id=USER,
        action="probe.late",
        entity="probe",
        entity_id="2",
    )


async def test_using_the_session_after_commit_raises(
    admin_db: AsyncSession, tenant_id: uuid.UUID
) -> None:
    async with unit_of_work(tenant_id=tenant_id, user_id=USER) as uow:
        session = uow.session  # referencia tomada antes de confirmar (como un repositorio)
        await _audit(uow, action="probe.ok")
        await uow.commit()

        with pytest.raises(RuntimeError):
            _ = uow.session
        with pytest.raises(RuntimeError):
            await uow.commit()
        # Una referencia anterior tampoco puede abrir otra transacción (que no tendría contexto).
        with pytest.raises(RuntimeError):
            await session.execute(text("select 1"))
        with pytest.raises(RuntimeError):
            await session.scalar(select(func.count()).select_from(AuditLog))
        # `add` y `connection()` abren transacción antes de cualquier evento: dentro del bloque
        # los frena SQLAlchemy (la transacción del contexto ya está cerrada).
        with pytest.raises(InvalidRequestError):
            session.add(_late_row(tenant_id))
        with pytest.raises(InvalidRequestError):
            await session.connection()

    # Fuera del bloque `add` no toca la base, pero pedir conexión o escribir sí falla.
    with pytest.raises(RuntimeError):
        await session.connection()
    session.add(_late_row(tenant_id))
    with pytest.raises(RuntimeError):
        await session.flush()
    with pytest.raises(RuntimeError):
        await session.commit()
    await session.close()

    actions = list((await admin_db.scalars(select(AuditLog.action))).all())
    await admin_db.commit()
    assert actions == ["probe.ok"]


async def test_committed_objects_stay_readable(tenant_id: uuid.UUID) -> None:
    """`expire_on_commit=False`: lo cargado sigue disponible para serializar la respuesta."""
    async with unit_of_work(tenant_id=tenant_id, user_id=USER) as uow:
        await _audit(uow, action="probe.readable")
        row = (await uow.session.scalars(select(AuditLog))).one()
        await uow.commit()

    assert row.action == "probe.readable"
    assert row.tenant_id == tenant_id


# --- Dependencia `UowDep` --------------------------------------------------------------------


@pytest.fixture
async def uow_client() -> AsyncIterator[httpx.AsyncClient]:
    app = FastAPI()

    @app.post("/probe")
    async def probe(uow: UowDep, commit: bool = True) -> dict[str, str]:
        await _audit(uow, action="probe.http")
        tenant = await uow.session.scalar(text("select current_setting('app.tenant_id', true)"))
        if commit:
            await uow.commit()
        return {"tenant": str(tenant), "user": str(uow.user_id)}

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client


async def test_uow_dependency_uses_the_principal(
    admin_db: AsyncSession, uow_client: httpx.AsyncClient
) -> None:
    tenant = await add_tenant(admin_db, "comercio-dep", "Comercio Dep")
    member = await add_member(admin_db, tenant, "admin@dep.com", Role.admin)
    await admin_db.commit()

    response = await uow_client.post("/probe", headers=bearer(member))

    assert response.status_code == 200, response.text
    assert response.json() == {"tenant": str(tenant), "user": str(member.user_id)}
    assert await _audit_count(admin_db) == 1


async def test_uow_dependency_without_commit_discards(
    admin_db: AsyncSession, uow_client: httpx.AsyncClient
) -> None:
    tenant = await add_tenant(admin_db, "comercio-dep", "Comercio Dep")
    member = await add_member(admin_db, tenant, "admin@dep.com", Role.admin)
    await admin_db.commit()

    response = await uow_client.post("/probe?commit=false", headers=bearer(member))

    assert response.status_code == 200, response.text
    assert await _audit_count(admin_db) == 0


async def test_uow_dependency_requires_a_token(uow_client: httpx.AsyncClient) -> None:
    response = await uow_client.post("/probe")

    assert response.status_code == 401
