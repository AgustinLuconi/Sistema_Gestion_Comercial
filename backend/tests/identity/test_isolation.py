import uuid
from dataclasses import dataclass

import pytest
from psycopg.errors import InsufficientPrivilege
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.audit import AuditLog
from app.core.db import tenant_session
from app.modules.identity.models import LoginAttempt, Membership, Tenant, User
from tests.db_guard import assert_test_database


@dataclass
class World:
    tenant_a: uuid.UUID
    tenant_b: uuid.UUID
    tenant_c: uuid.UUID
    user_a: uuid.UUID
    user_b: uuid.UUID
    user_ab: uuid.UUID


async def _tenant(db: AsyncSession, name: str, slug: str) -> uuid.UUID:
    tenant = Tenant(name=name, slug=slug)
    db.add(tenant)
    await db.flush()
    return tenant.id


async def _user(db: AsyncSession, email: str) -> uuid.UUID:
    user = User(email=email, password_hash="hash")
    db.add(user)
    await db.flush()
    return user.id


@pytest.fixture
async def world(admin_db: AsyncSession) -> World:
    """Comercios A, B y C; un usuario en A, otro en B y uno en A y B (creados con sc_admin)."""
    tenant_a = await _tenant(admin_db, "Comercio A", "comercio-a")
    tenant_b = await _tenant(admin_db, "Comercio B", "comercio-b")
    tenant_c = await _tenant(admin_db, "Comercio C", "comercio-c")
    user_a = await _user(admin_db, "ana@a.com")
    user_b = await _user(admin_db, "beto@b.com")
    user_ab = await _user(admin_db, "dora@ab.com")
    admin_db.add_all(
        [
            Membership(tenant_id=tenant_a, user_id=user_a, role="owner"),
            Membership(tenant_id=tenant_b, user_id=user_b, role="owner"),
            Membership(tenant_id=tenant_a, user_id=user_ab, role="admin"),
            Membership(tenant_id=tenant_b, user_id=user_ab, role="cashier"),
        ]
    )
    await admin_db.commit()
    return World(tenant_a, tenant_b, tenant_c, user_a, user_b, user_ab)


def _assert_permission_denied(excinfo: pytest.ExceptionInfo[DBAPIError], table: str) -> None:
    # Una violación de política de RLS también es SQLSTATE 42501: se exige el mensaje de
    # falta de privilegio sobre la tabla para no confundir REVOKE con RLS.
    assert isinstance(excinfo.value.orig, InsufficientPrivilege)
    assert f"permission denied for table {table}" in str(excinfo.value.orig)


async def test_member_sees_only_own_tenant_memberships(world: World) -> None:
    async with tenant_session(tenant_id=world.tenant_a) as session:
        rows = (await session.execute(select(Membership.tenant_id, Membership.user_id))).all()
        tenants = (await session.scalars(select(Tenant.id))).all()

    assert {tuple(row) for row in rows} == {
        (world.tenant_a, world.user_a),
        (world.tenant_a, world.user_ab),
    }
    assert tenants == [world.tenant_a]


async def test_user_context_lists_own_memberships_across_tenants(world: World) -> None:
    async with tenant_session(user_id=world.user_ab) as session:
        memberships = (
            await session.execute(
                select(Membership.user_id, Membership.role, Tenant.name)
                .join(Tenant, Tenant.id == Membership.tenant_id)
                .order_by(Tenant.name)
            )
        ).all()
        all_memberships = await session.scalar(select(func.count()).select_from(Membership))
        tenant_names = (await session.scalars(select(Tenant.name).order_by(Tenant.name))).all()

    assert [tuple(row) for row in memberships] == [
        (world.user_ab, "admin", "Comercio A"),
        (world.user_ab, "cashier", "Comercio B"),
    ]
    assert all_memberships == 2, "no debe ver membresías de otros usuarios"
    assert tenant_names == ["Comercio A", "Comercio B"], "no debe ver comercios ajenos (C)"


async def test_no_context_sees_nothing(world: World, admin_db: AsyncSession) -> None:
    admin_db.add_all(
        [
            AuditLog(tenant_id=world.tenant_a, action="user.created", entity="user", entity_id="1"),
            AuditLog(tenant_id=None, action="tenant.created", entity="tenant", entity_id="2"),
        ]
    )
    await admin_db.commit()

    async with tenant_session() as session:
        for table in ("memberships", "tenants", "audit_log"):
            count = await session.scalar(text(f"select count(*) from {table}"))
            assert count == 0, f"{table} debe estar vacía sin contexto"


async def test_app_role_cannot_write_tenants_or_modify_audit_log(world: World) -> None:
    async with tenant_session(tenant_id=world.tenant_a) as session:
        session.add(
            AuditLog(
                tenant_id=world.tenant_a, action="price.changed", entity="product", entity_id="9"
            )
        )

    forbidden = [
        ("tenants", "insert into tenants (name, slug) values ('Intruso', 'intruso')"),
        ("tenants", "update tenants set name = 'Hackeado'"),
        ("tenants", "delete from tenants"),
        ("audit_log", "update audit_log set action = 'borrado'"),
        ("audit_log", "delete from audit_log"),
    ]
    for table, statement in forbidden:
        with pytest.raises(DBAPIError) as excinfo:
            async with tenant_session(tenant_id=world.tenant_a) as session:
                await session.execute(text(statement))
        _assert_permission_denied(excinfo, table)

    async with tenant_session(tenant_id=world.tenant_a) as session:
        assert await session.scalar(select(Tenant.name)) == "Comercio A"
        assert await session.scalar(select(AuditLog.action)) == "price.changed"


async def test_audit_log_scoped_to_tenant(world: World) -> None:
    async with tenant_session(tenant_id=world.tenant_a, user_id=world.user_a) as session:
        session.add(
            AuditLog(
                tenant_id=world.tenant_a,
                actor_user_id=world.user_a,
                action="price.changed",
                entity="product",
                entity_id="42",
                data={"before": "10.00", "after": "12.00"},
            )
        )

    async with tenant_session(tenant_id=world.tenant_b) as session:
        assert await session.scalar(select(func.count()).select_from(AuditLog)) == 0

    # SQL sin RETURNING: con RETURNING también se aplicaría la política de SELECT y el test
    # no probaría el WITH CHECK del INSERT.
    with pytest.raises(DBAPIError) as excinfo:
        async with tenant_session(tenant_id=world.tenant_b) as session:
            await session.execute(
                text(
                    "insert into audit_log (tenant_id, action, entity, entity_id) "
                    "values (:t, 'x', 'y', 'z')"
                ),
                {"t": world.tenant_a},
            )
    assert isinstance(excinfo.value.orig, InsufficientPrivilege)

    async with tenant_session(tenant_id=world.tenant_a) as session:
        rows = (await session.scalars(select(AuditLog))).all()
    assert [(row.action, row.data) for row in rows] == [
        ("price.changed", {"before": "10.00", "after": "12.00"})
    ]


async def test_membership_writes_limited_to_current_tenant(world: World) -> None:
    # SQL sin RETURNING, para que solo actúe la política de INSERT (ver test anterior).
    # Incluye al propio usuario en el contexto: tampoco así puede sumarse a otro comercio.
    with pytest.raises(DBAPIError) as excinfo:
        async with tenant_session(tenant_id=world.tenant_a, user_id=world.user_a) as session:
            await session.execute(
                text("insert into memberships (tenant_id, user_id, role) values (:t, :u, 'owner')"),
                {"t": world.tenant_b, "u": world.user_a},
            )
    assert isinstance(excinfo.value.orig, InsufficientPrivilege)

    async with tenant_session(user_id=world.user_ab) as session:
        updated = await session.execute(text("update memberships set role = 'owner'"))
        deleted = await session.execute(text("delete from memberships"))
    assert updated.rowcount == 0, "sin comercio no puede modificar sus membresías"
    assert deleted.rowcount == 0

    async with tenant_session(tenant_id=world.tenant_a, user_id=world.user_ab) as session:
        updated = await session.execute(
            text("update memberships set role = 'owner' where user_id = :u"),
            {"u": world.user_ab},
        )
    assert updated.rowcount == 1, "solo la membresía del comercio activo (A), no la de B"

    async with tenant_session(user_id=world.user_ab) as session:
        roles = (await session.execute(select(Membership.tenant_id, Membership.role))).all()
    assert {tuple(row) for row in roles} == {
        (world.tenant_a, "owner"),
        (world.tenant_b, "cashier"),
    }


async def test_membership_update_cannot_move_to_another_tenant(world: World) -> None:
    # Sin RETURNING: la fila es visible (USING), así que solo el WITH CHECK puede frenarla.
    with pytest.raises(DBAPIError) as excinfo:
        async with tenant_session(tenant_id=world.tenant_a, user_id=world.user_a) as session:
            await session.execute(
                text("update memberships set tenant_id = :other where user_id = :u"),
                {"other": world.tenant_b, "u": world.user_a},
            )
    assert isinstance(excinfo.value.orig, InsufficientPrivilege)
    assert "row-level security" in str(excinfo.value.orig)

    async with tenant_session(user_id=world.user_a) as session:
        tenants = (await session.scalars(select(Membership.tenant_id))).all()
    assert tenants == [world.tenant_a]


async def test_membership_delete_in_current_tenant_removes_exactly_one_row(
    world: World, admin_db: AsyncSession
) -> None:
    async with tenant_session(tenant_id=world.tenant_a, user_id=world.user_a) as session:
        deleted = await session.execute(
            text("delete from memberships where user_id = :u"), {"u": world.user_ab}
        )
    assert deleted.rowcount == 1, "solo la membresía del comercio activo (A), no la de B"

    rows = (await admin_db.execute(select(Membership.tenant_id, Membership.user_id))).all()
    assert {tuple(row) for row in rows} == {
        (world.tenant_a, world.user_a),
        (world.tenant_b, world.user_b),
        (world.tenant_b, world.user_ab),
    }


async def test_admin_can_write_bigserial_tables(admin_db: AsyncSession) -> None:
    """El CLI de operador (sc_admin) escribe audit_log; necesita usar sus secuencias."""
    admin_db.add_all(
        [
            AuditLog(tenant_id=None, action="tenant.created", entity="tenant", entity_id="1"),
            LoginAttempt(email="ana@a.com", ip="127.0.0.1", succeeded=False),
        ]
    )
    await admin_db.commit()
    assert await admin_db.scalar(select(func.count()).select_from(AuditLog)) == 1
    assert await admin_db.scalar(select(func.count()).select_from(LoginAttempt)) == 1


async def test_admin_can_use_sequences_of_tables_created_after_migrations(
    admin_db: AsyncSession,
) -> None:
    """Privilegios por defecto: una tabla nueva de sc_owner con `serial` es usable por sc_admin."""
    from app.core.config import get_settings

    url = get_settings().database_owner_url
    assert_test_database(url)
    owner = create_async_engine(url, poolclass=NullPool)
    try:
        async with owner.begin() as conn:
            await conn.execute(text("create table seq_probe (id serial primary key, note text)"))
        try:
            await admin_db.execute(text("insert into seq_probe (note) values ('x')"))
            await admin_db.commit()
            assert await admin_db.scalar(text("select count(*) from seq_probe")) == 1
            await admin_db.commit()
        finally:
            await admin_db.rollback()
            async with owner.begin() as conn:
                await conn.execute(text("drop table if exists seq_probe"))
    finally:
        await owner.dispose()
