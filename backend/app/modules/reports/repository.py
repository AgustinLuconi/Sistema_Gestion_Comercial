"""Consultas de solo lectura para los reportes. Leen tablas de varios módulos; el aislamiento por
comercio lo da RLS."""

from datetime import date
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import Date, case, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.catalog.models import Product, Status
from app.modules.parties.models import Supplier
from app.modules.purchasing.models import (
    PurchaseOrder,
    PurchaseOrderItem,
    PurchaseReceipt,
    PurchaseReceiptItem,
)
from app.modules.sales.models import PaymentMethod, Sale, SaleItem, SalePayment, SaleStatus

# Zona del comercio para cortar los días. Todos los comercios son de Argentina por ahora (ver
# docs/deuda-tecnica.md: una zona por comercio).
BUSINESS_TZ = "America/Argentina/Buenos_Aires"
ALERTS_LIMIT = 100


def _local_day(column: Any) -> Any:
    return cast(func.timezone(BUSINESS_TZ, column), Date)


def _in_period(column: Any, date_from: date, date_to: date) -> Any:
    day = _local_day(column)
    return (day >= date_from) & (day <= date_to)


class ReportRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def sales_totals(
        self, date_from: date, date_to: date
    ) -> tuple[int, Decimal, int, Decimal]:
        completed = Sale.status == SaleStatus.completed
        voided = Sale.status == SaleStatus.voided
        row = (
            await self.session.execute(
                select(
                    func.count().filter(completed),
                    func.coalesce(func.sum(Sale.total).filter(completed), 0),
                    func.count().filter(voided),
                    func.coalesce(func.sum(Sale.total).filter(voided), 0),
                ).where(_in_period(Sale.created_at, date_from, date_to))
            )
        ).one()
        return int(row[0]), Decimal(row[1]), int(row[2]), Decimal(row[3])

    async def payments(self, date_from: date, date_to: date) -> dict[PaymentMethod, Decimal]:
        rows = (
            await self.session.execute(
                select(SalePayment.method, func.sum(SalePayment.amount))
                .join(Sale, Sale.id == SalePayment.sale_id)
                .where(
                    Sale.status == SaleStatus.completed,
                    _in_period(Sale.created_at, date_from, date_to),
                )
                .group_by(SalePayment.method)
            )
        ).all()
        return {PaymentMethod(method): Decimal(total) for method, total in rows}

    async def sales_by_day(self, date_from: date, date_to: date) -> dict[date, tuple[int, Decimal]]:
        day = _local_day(Sale.created_at).label("day")
        rows = (
            await self.session.execute(
                select(day, func.count(), func.sum(Sale.total))
                .where(
                    Sale.status == SaleStatus.completed,
                    _in_period(Sale.created_at, date_from, date_to),
                )
                .group_by(day)
            )
        ).all()
        return {d: (int(count), Decimal(total)) for d, count, total in rows}

    async def top_products(
        self, date_from: date, date_to: date, limit: int, order_by_total: bool
    ) -> list[tuple[UUID, str, str, Decimal, Decimal]]:
        quantity = func.sum(SaleItem.quantity).label("quantity")
        total = func.sum(SaleItem.line_total).label("total")
        # El nombre y el SKU vigentes del producto; si se borró, los de la última venta.
        stmt = (
            select(
                SaleItem.product_id,
                func.coalesce(func.max(Product.name), func.max(SaleItem.product_name)),
                func.coalesce(func.max(Product.sku), func.max(SaleItem.product_sku)),
                quantity,
                total,
            )
            .join(Sale, Sale.id == SaleItem.sale_id)
            .outerjoin(Product, (Product.id == SaleItem.product_id) & Product.deleted_at.is_(None))
            .where(
                Sale.status == SaleStatus.completed,
                _in_period(Sale.created_at, date_from, date_to),
            )
            .group_by(SaleItem.product_id)
            .order_by((total if order_by_total else quantity).desc(), SaleItem.product_id)
            .limit(limit)
        )
        rows = (await self.session.execute(stmt)).all()
        return [(r[0], r[1], r[2], Decimal(r[3]), Decimal(r[4])) for r in rows]

    async def inventory(self) -> tuple[int, int, int, Decimal, Decimal]:
        qty, minimum = Product.stock_quantity, Product.min_stock
        low = (qty > 0) & minimum.is_not(None) & (qty <= minimum)
        positive = case((qty > 0, qty), else_=0)
        row = (
            await self.session.execute(
                select(
                    func.count(),
                    func.count().filter(qty == 0),
                    func.count().filter(low),
                    func.coalesce(func.sum(positive * Product.cost), 0),
                    func.coalesce(func.sum(positive * Product.sale_price), 0),
                ).where(Product.deleted_at.is_(None), Product.status == Status.active)
            )
        ).one()
        return int(row[0]), int(row[1]), int(row[2]), Decimal(row[3]), Decimal(row[4])

    async def stock_alerts(self) -> list[Product]:
        qty, minimum = Product.stock_quantity, Product.min_stock
        stmt = (
            select(Product)
            .where(
                Product.deleted_at.is_(None),
                Product.status == Status.active,
                (qty == 0) | (minimum.is_not(None) & (qty <= minimum)),
            )
            # Primero sin stock; después, los que están más lejos de su mínimo.
            .order_by(
                (qty > 0).asc(),
                (qty / func.nullif(minimum, 0)).asc().nulls_first(),
                Product.name,
                Product.id,
            )
            .limit(ALERTS_LIMIT)
        )
        return list((await self.session.scalars(stmt)).all())

    async def purchases_by_supplier(
        self, date_from: date, date_to: date
    ) -> list[tuple[UUID, str, int, Decimal]]:
        value = func.sum(
            PurchaseReceiptItem.quantity * PurchaseOrderItem.unit_cost * PurchaseOrder.exchange_rate
        )
        stmt = (
            select(
                PurchaseOrder.supplier_id,
                func.max(Supplier.name),
                func.count(func.distinct(PurchaseReceipt.id)),
                value,
            )
            .select_from(PurchaseReceiptItem)
            .join(PurchaseReceipt, PurchaseReceipt.id == PurchaseReceiptItem.receipt_id)
            .join(PurchaseOrderItem, PurchaseOrderItem.id == PurchaseReceiptItem.order_item_id)
            .join(PurchaseOrder, PurchaseOrder.id == PurchaseReceipt.order_id)
            .join(Supplier, Supplier.id == PurchaseOrder.supplier_id)
            .where(_in_period(PurchaseReceipt.received_at, date_from, date_to))
            .group_by(PurchaseOrder.supplier_id)
            .order_by(value.desc(), PurchaseOrder.supplier_id)
        )
        rows = (await self.session.execute(stmt)).all()
        return [(r[0], r[1], int(r[2]), Decimal(r[3])) for r in rows]
