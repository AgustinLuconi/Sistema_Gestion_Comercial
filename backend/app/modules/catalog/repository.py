"""Consultas y escrituras de categorías y productos (siempre solo los no borrados)."""

from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from sqlalchemy import Select, exists, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.pagination import PageParams, escape_like, paginate, total_count
from app.modules.catalog.models import (
    CATEGORY_NAME_INDEX,
    PRODUCT_SKU_INDEX,
    Category,
    CategorySortKey,
    Product,
    ProductSortKey,
    StockLevel,
)

# Bloqueo de fila opcional: `share` (FOR SHARE) para referenciarla sin que se borre en el medio;
# `update` (FOR UPDATE) para borrarla o cambiar su saldo sin que nadie la toque en el medio.
RowLock = Literal["share", "update"]

_PRODUCT_SORT_COLUMNS: dict[str, Any] = {
    "name": Product.name,
    "sku": Product.sku,
    "sale_price": Product.sale_price,
    "stock_quantity": Product.stock_quantity,
    "created_at": Product.created_at,
    "cost": Product.cost,
    "markup_pct": Product.markup_pct,
}


class DuplicateKey(Exception):
    """Violación de un índice único; `index` es el nombre del índice."""

    def __init__(self, index: str) -> None:
        super().__init__(index)
        self.index = index


async def _flush(session: AsyncSession) -> None:
    """`flush` que traduce la violación de un índice único conocido a `DuplicateKey`."""
    try:
        await session.flush()
    except IntegrityError as exc:
        diag = getattr(exc.orig, "diag", None)
        name = getattr(diag, "constraint_name", None)
        if name in (CATEGORY_NAME_INDEX, PRODUCT_SKU_INDEX):
            raise DuplicateKey(name) from exc
        raise


def _contains(column: Any, q: str) -> Any:
    return column.ilike(f"%{escape_like(q)}%", escape="\\")


def _locked[T: Select[Any]](stmt: T, lock: RowLock | None) -> T:
    return stmt if lock is None else stmt.with_for_update(read=lock == "share")


def _order[T: Select[Any]](stmt: T, column: Any, descending: bool, tiebreak: Any) -> T:
    return stmt.order_by(column.desc() if descending else column.asc(), tiebreak)


class CategoryRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, category_id: UUID, *, lock: RowLock | None = None) -> Category | None:
        stmt = select(Category).where(Category.id == category_id, Category.deleted_at.is_(None))
        return await self.session.scalar(_locked(stmt, lock))

    async def add(self, category: Category) -> None:
        self.session.add(category)
        await _flush(self.session)

    async def flush(self) -> None:
        await _flush(self.session)

    async def list(
        self, params: PageParams, *, q: str | None, sort: CategorySortKey
    ) -> tuple[list[Category], int]:
        stmt = select(Category).where(Category.deleted_at.is_(None))
        if q:
            stmt = stmt.where(_contains(Category.name, q))
        column = Category.name if sort.endswith("name") else Category.created_at
        stmt = _order(stmt, column, sort.startswith("-"), Category.id)
        items = list((await self.session.scalars(paginate(stmt, params))).all())
        return items, await total_count(self.session, stmt)


class ProductRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, product_id: UUID, *, lock: RowLock | None = None) -> Product | None:
        stmt = select(Product).where(Product.id == product_id, Product.deleted_at.is_(None))
        return await self.session.scalar(_locked(stmt, lock))

    async def add(self, product: Product) -> None:
        self.session.add(product)
        await _flush(self.session)

    async def flush(self) -> None:
        await _flush(self.session)

    async def any_in_category(self, category_id: UUID) -> bool:
        return bool(
            await self.session.scalar(
                select(
                    exists().where(Product.category_id == category_id, Product.deleted_at.is_(None))
                )
            )
        )

    async def any_from_supplier(self, supplier_id: UUID) -> bool:
        return bool(
            await self.session.scalar(
                select(
                    exists().where(Product.supplier_id == supplier_id, Product.deleted_at.is_(None))
                )
            )
        )

    async def list(
        self,
        params: PageParams,
        *,
        q: str | None,
        category_id: UUID | None,
        status: str | None,
        supplier_id: UUID | None,
        stock_level: StockLevel | None,
        sort: ProductSortKey,
    ) -> tuple[list[Product], int]:
        stmt = select(Product).where(Product.deleted_at.is_(None))
        if q:  # solo nombre y SKU: nunca campos ocultos
            stmt = stmt.where(or_(_contains(Product.name, q), _contains(Product.sku, q)))
        if category_id is not None:
            stmt = stmt.where(Product.category_id == category_id)
        if status:
            stmt = stmt.where(Product.status == status)
        if supplier_id is not None:
            stmt = stmt.where(Product.supplier_id == supplier_id)
        if stock_level is not None:
            stmt = stmt.where(_stock_level_condition(stock_level))
        stmt = _order(
            stmt, _PRODUCT_SORT_COLUMNS[sort.lstrip("-")], sort.startswith("-"), Product.id
        )
        items = list((await self.session.scalars(paginate(stmt, params))).all())
        return items, await total_count(self.session, stmt)


def _stock_level_condition(level: StockLevel) -> Any:
    qty, minimum = Product.stock_quantity, Product.min_stock
    zero = Decimal(0)
    if level == StockLevel.sin_stock:
        return qty == zero
    if level == StockLevel.bajo:
        return (qty > zero) & minimum.is_not(None) & (qty <= minimum)
    return qty > func.coalesce(minimum, zero)
