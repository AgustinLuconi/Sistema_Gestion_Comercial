"""`flush_unique` traduce solo los índices únicos que el módulo declara; `with_row_lock`."""

import pytest
from sqlalchemy import select
from sqlalchemy.dialects import postgresql
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.persistence import DuplicateKey, flush_unique, with_row_lock
from app.modules.catalog.models import CATEGORY_NAME_INDEX, Category
from tests.factories import add_tenant


async def _duplicate_categories(db: AsyncSession) -> None:
    tenant = await add_tenant(db, "comercio-a", "Comercio A")
    db.add(Category(tenant_id=tenant, name="Bebidas"))
    await db.flush()
    db.add(Category(tenant_id=tenant, name="BEBIDAS"))


async def test_known_index_becomes_duplicate_key(admin_db: AsyncSession) -> None:
    await _duplicate_categories(admin_db)
    with pytest.raises(DuplicateKey) as excinfo:
        await flush_unique(admin_db, {CATEGORY_NAME_INDEX})
    assert excinfo.value.index == CATEGORY_NAME_INDEX
    assert isinstance(excinfo.value.__cause__, IntegrityError)
    await admin_db.rollback()


async def test_unknown_index_stays_integrity_error(admin_db: AsyncSession) -> None:
    await _duplicate_categories(admin_db)
    with pytest.raises(IntegrityError):
        await flush_unique(admin_db, {"uq_otro_indice"})
    await admin_db.rollback()


def test_with_row_lock_adds_the_requested_clause() -> None:
    stmt = select(Category)
    dialect = postgresql.dialect()  # type: ignore[no-untyped-call]
    assert with_row_lock(stmt, None) is stmt
    assert str(with_row_lock(stmt, "update").compile(dialect=dialect)).endswith("FOR UPDATE")
    assert str(with_row_lock(stmt, "share").compile(dialect=dialect)).endswith("FOR SHARE")


def test_locked_read_replaces_the_copy_loaded_in_the_session() -> None:
    stmt = select(Category)
    assert "populate_existing" not in with_row_lock(stmt, None).get_execution_options()
    for lock in ("share", "update"):
        options = with_row_lock(stmt, lock).get_execution_options()  # type: ignore[arg-type]
        assert options["populate_existing"] is True
