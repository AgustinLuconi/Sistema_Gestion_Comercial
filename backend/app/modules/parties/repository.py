"""Consultas y escrituras de proveedores y clientes (siempre solo los no borrados)."""

from typing import Any, Literal
from uuid import UUID

from sqlalchemy import Select, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.pagination import PageParams, escape_like, paginate, total_count
from app.modules.parties.documents import digits_only
from app.modules.parties.models import Customer, SortKey, Supplier

SUPPLIER_TAX_ID_INDEX = "uq_suppliers_tenant_id_tax_id"
CUSTOMER_DOCUMENT_INDEX = "uq_customers_tenant_id_doc_type_doc_number"


# Bloqueo de fila opcional al leer: `share` (FOR SHARE) para que nadie la borre mientras se la
# referencia; `update` (FOR UPDATE) para borrarla sin que nadie la referencie mientras tanto.
RowLock = Literal["share", "update"]


class DuplicateKey(Exception):
    """Violación de un índice único; `index` es el nombre del índice."""

    def __init__(self, index: str) -> None:
        super().__init__(index)
        self.index = index


def _order[T: Select[Any]](stmt: T, model: type[Supplier] | type[Customer], sort: SortKey) -> T:
    column = model.name if sort.endswith("name") else model.created_at
    column_ordered = column.desc() if sort.startswith("-") else column.asc()
    return stmt.order_by(column_ordered, model.id)


def _contains(column: Any, q: str) -> Any:
    return column.ilike(f"%{escape_like(q)}%", escape="\\")


async def _flush(session: AsyncSession) -> None:
    """`flush` que traduce la violación de un índice único a `DuplicateKey`."""
    try:
        await session.flush()
    except IntegrityError as exc:
        diag = getattr(exc.orig, "diag", None)
        name = getattr(diag, "constraint_name", None)
        if name in (SUPPLIER_TAX_ID_INDEX, CUSTOMER_DOCUMENT_INDEX):
            raise DuplicateKey(name) from exc
        raise


class SupplierRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, supplier_id: UUID, *, lock: RowLock | None = None) -> Supplier | None:
        stmt = select(Supplier).where(Supplier.id == supplier_id, Supplier.deleted_at.is_(None))
        if lock is not None:
            stmt = stmt.with_for_update(read=lock == "share")
        return await self.session.scalar(stmt)

    async def add(self, supplier: Supplier) -> None:
        self.session.add(supplier)
        await _flush(self.session)

    async def flush(self) -> None:
        await _flush(self.session)

    async def list(
        self,
        params: PageParams,
        *,
        q: str | None,
        status: str | None,
        category: str | None,
        sort: SortKey,
    ) -> tuple[list[Supplier], int]:
        stmt = select(Supplier).where(Supplier.deleted_at.is_(None))
        if q:
            matches = [
                _contains(c, q) for c in (Supplier.name, Supplier.contact_name, Supplier.email)
            ]
            if digits := digits_only(q):  # `q="-"` no debe coincidir con todo CUIT
                matches.append(_contains(Supplier.tax_id, digits))
            stmt = stmt.where(or_(*matches))
        if status:
            stmt = stmt.where(Supplier.status == status)
        if category:
            stmt = stmt.where(Supplier.category == category)
        stmt = _order(stmt, Supplier, sort)
        items = list((await self.session.scalars(paginate(stmt, params))).all())
        return items, await total_count(self.session, stmt)


class CustomerRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, customer_id: UUID, *, lock: RowLock | None = None) -> Customer | None:
        stmt = select(Customer).where(Customer.id == customer_id, Customer.deleted_at.is_(None))
        if lock is not None:
            stmt = stmt.with_for_update(read=lock == "share")
        return await self.session.scalar(stmt)

    async def add(self, customer: Customer) -> None:
        self.session.add(customer)
        await _flush(self.session)

    async def flush(self) -> None:
        await _flush(self.session)

    async def list(
        self,
        params: PageParams,
        *,
        q: str | None,
        status: str | None,
        category: str | None,
        iva_condition: str | None,
        sort: SortKey,
    ) -> tuple[list[Customer], int]:
        stmt = select(Customer).where(Customer.deleted_at.is_(None))
        if q:
            matches = [_contains(c, q) for c in (Customer.name, Customer.email)]
            if digits := digits_only(q):  # `q="-"` no debe coincidir con todo documento
                matches.append(_contains(Customer.doc_number, digits))
            stmt = stmt.where(or_(*matches))
        if status:
            stmt = stmt.where(Customer.status == status)
        if category:
            stmt = stmt.where(Customer.category == category)
        if iva_condition:
            stmt = stmt.where(Customer.iva_condition == iva_condition)
        stmt = _order(stmt, Customer, sort)
        items = list((await self.session.scalars(paginate(stmt, params))).all())
        return items, await total_count(self.session, stmt)
