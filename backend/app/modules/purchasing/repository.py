"""Consultas y escrituras de compras, dentro de la transacción de la unidad de trabajo. El
aislamiento por comercio lo da RLS."""

from dataclasses import dataclass
from decimal import Decimal
from uuid import UUID

from sqlalchemy import delete, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.pagination import PageParams, paginate, total_count
from app.core.persistence import RowLock, flush_unique, with_row_lock
from app.modules.catalog.models import Product
from app.modules.parties.models import Supplier
from app.modules.purchasing.models import (
    ORDER_NUMBER_CONSTRAINT,
    OrderStatus,
    PurchaseOrder,
    PurchaseOrderItem,
    PurchaseReceipt,
    PurchaseReceiptItem,
)


@dataclass(frozen=True)
class ItemRow:
    item: PurchaseOrderItem
    product_name: str
    product_sku: str


class PurchaseOrderRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def lock_numbering(self, tenant_id: UUID) -> None:
        """Serializa las altas de órdenes del comercio hasta el fin de la transacción, para que
        el número sea correlativo."""
        await self.session.execute(
            text("select pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": f"purchase_orders:{tenant_id}"},
        )

    async def next_number(self) -> int:
        current = await self.session.scalar(
            select(func.coalesce(func.max(PurchaseOrder.number), 0))
        )
        return int(current or 0) + 1

    async def add(self, order: PurchaseOrder) -> None:
        self.session.add(order)
        await flush_unique(self.session, {ORDER_NUMBER_CONSTRAINT})

    async def replace_items(self, order_id: UUID, items: list[PurchaseOrderItem]) -> None:
        await self.session.execute(
            delete(PurchaseOrderItem).where(PurchaseOrderItem.order_id == order_id)
        )
        for item in items:
            item.order_id = order_id
        self.session.add_all(items)
        await self.session.flush()

    async def flush(self) -> None:
        await self.session.flush()

    async def get(self, order_id: UUID, *, lock: RowLock | None = None) -> PurchaseOrder | None:
        stmt = select(PurchaseOrder).where(PurchaseOrder.id == order_id)
        return await self.session.scalar(with_row_lock(stmt, lock))

    async def supplier_name(self, supplier_id: UUID) -> str:
        # El proveedor puede estar borrado (borrado lógico): la orden conserva su nombre.
        name = await self.session.scalar(select(Supplier.name).where(Supplier.id == supplier_id))
        return name or ""

    async def items(self, order_id: UUID) -> list[ItemRow]:
        stmt = (
            select(PurchaseOrderItem, Product.name, Product.sku)
            .join(Product, Product.id == PurchaseOrderItem.product_id)
            .where(PurchaseOrderItem.order_id == order_id)
            .order_by(PurchaseOrderItem.position)
        )
        rows = (await self.session.execute(stmt)).all()
        return [ItemRow(item, name, sku) for item, name, sku in rows]

    async def totals(self, order_ids: list[UUID]) -> dict[UUID, Decimal]:
        """Suma de cantidad × costo por orden, sin redondear (en la moneda de la orden)."""
        if not order_ids:
            return {}
        rows = (
            await self.session.execute(
                select(
                    PurchaseOrderItem.order_id,
                    func.sum(PurchaseOrderItem.quantity * PurchaseOrderItem.unit_cost),
                )
                .where(PurchaseOrderItem.order_id.in_(order_ids))
                .group_by(PurchaseOrderItem.order_id)
            )
        ).all()
        return {order_id: Decimal(total) for order_id, total in rows}

    async def supplier_names(self, supplier_ids: set[UUID]) -> dict[UUID, str]:
        if not supplier_ids:
            return {}
        rows = (
            await self.session.execute(
                select(Supplier.id, Supplier.name).where(Supplier.id.in_(supplier_ids))
            )
        ).all()
        return {supplier_id: name for supplier_id, name in rows}

    async def list(
        self,
        params: PageParams,
        *,
        status: OrderStatus | None,
        supplier_id: UUID | None,
    ) -> tuple[list[PurchaseOrder], int]:
        """Órdenes de la más nueva a la más vieja."""
        stmt = select(PurchaseOrder)
        if status is not None:
            stmt = stmt.where(PurchaseOrder.status == status)
        if supplier_id is not None:
            stmt = stmt.where(PurchaseOrder.supplier_id == supplier_id)
        stmt = stmt.order_by(PurchaseOrder.number.desc())
        items = list((await self.session.scalars(paginate(stmt, params))).all())
        return items, await total_count(self.session, stmt)


class PurchaseReceiptRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def add(self, receipt: PurchaseReceipt) -> None:
        self.session.add(receipt)
        await self.session.flush()

    async def add_items(self, receipt_id: UUID, items: list[PurchaseReceiptItem]) -> None:
        """Las líneas se insertan completas: `sc_app` no puede editarlas después."""
        for item in items:
            item.receipt_id = receipt_id
        self.session.add_all(items)
        await self.session.flush()

    async def for_order(
        self, order_id: UUID
    ) -> list[tuple[PurchaseReceipt, list[PurchaseReceiptItem]]]:
        receipts = list(
            (
                await self.session.scalars(
                    select(PurchaseReceipt)
                    .where(PurchaseReceipt.order_id == order_id)
                    .order_by(PurchaseReceipt.received_at, PurchaseReceipt.id)
                )
            ).all()
        )
        if not receipts:
            return []
        lines = list(
            (
                await self.session.scalars(
                    select(PurchaseReceiptItem)
                    .where(PurchaseReceiptItem.receipt_id.in_([r.id for r in receipts]))
                    .order_by(PurchaseReceiptItem.id)
                )
            ).all()
        )
        by_receipt: dict[UUID, list[PurchaseReceiptItem]] = {r.id: [] for r in receipts}
        for line in lines:
            by_receipt[line.receipt_id].append(line)
        return [(r, by_receipt[r.id]) for r in receipts]
