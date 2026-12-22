"""Reportes de ventas, productos, stock y compras. Solo leen; no confirman nada.

Los días se cortan en hora argentina (`repository.BUSINESS_TZ`). El período es de `date_from` a
`date_to`, ambos inclusive; por defecto, los últimos 30 días hasta hoy. Como máximo 366 días.
"""

from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from zoneinfo import ZoneInfo

from app.core.clock import utcnow
from app.core.errors import Invalid
from app.core.uow import UnitOfWork
from app.modules.reports.repository import BUSINESS_TZ, ReportRepository
from app.modules.reports.schemas import (
    DaySales,
    InventoryReport,
    PaymentShare,
    Period,
    ProductSales,
    PurchasesReport,
    SalesReport,
    StockAlert,
    SupplierPurchases,
    TopProductsReport,
)

_CENTS = Decimal("0.01")
DEFAULT_DAYS = 30
MAX_DAYS = 366


def _money(value: Decimal) -> Decimal:
    return value.quantize(_CENTS, rounding=ROUND_HALF_UP)


def today(now: datetime | None = None) -> date:
    return (now or utcnow()).astimezone(ZoneInfo(BUSINESS_TZ)).date()


def period(date_from: date | None, date_to: date | None) -> Period:
    """`422 invalid_period` si empieza después de terminar; `422 period_too_long` si pasa de
    366 días."""
    end = date_to or today()
    start = date_from or end - timedelta(days=DEFAULT_DAYS - 1)
    if start > end:
        raise Invalid("invalid_period")
    if (end - start).days + 1 > MAX_DAYS:
        raise Invalid("period_too_long")
    return Period(date_from=start, date_to=end)


async def sales_report(uow: UnitOfWork, p: Period) -> SalesReport:
    repo = ReportRepository(uow.session)
    count, total, voided_count, voided_total = await repo.sales_totals(p.date_from, p.date_to)
    payments = await repo.payments(p.date_from, p.date_to)
    days = await repo.sales_by_day(p.date_from, p.date_to)
    by_day = []
    day = p.date_from
    while day <= p.date_to:
        n, amount = days.get(day, (0, Decimal(0)))
        by_day.append(DaySales(day=day, sales_count=n, total=_money(amount)))
        day += timedelta(days=1)
    return SalesReport(
        period=p,
        sales_count=count,
        total=_money(total),
        average_ticket=_money(total / count) if count else _money(Decimal(0)),
        voided_count=voided_count,
        voided_total=_money(voided_total),
        payments=[
            PaymentShare(method=method, amount=_money(amount))
            for method, amount in sorted(payments.items())
        ],
        by_day=by_day,
    )


async def top_products(
    uow: UnitOfWork, p: Period, *, limit: int, by_total: bool
) -> TopProductsReport:
    rows = await ReportRepository(uow.session).top_products(p.date_from, p.date_to, limit, by_total)
    return TopProductsReport(
        period=p,
        items=[
            ProductSales(
                product_id=pid,
                product_name=name,
                product_sku=sku,
                quantity=quantity,
                total=_money(total),
            )
            for pid, name, sku, quantity, total in rows
        ],
    )


async def inventory_report(uow: UnitOfWork) -> InventoryReport:
    repo = ReportRepository(uow.session)
    active, out, low, at_cost, at_price = await repo.inventory()
    return InventoryReport(
        active_products=active,
        out_of_stock_count=out,
        low_stock_count=low,
        value_at_cost=_money(at_cost),
        value_at_sale_price=_money(at_price),
        alerts=[
            StockAlert(
                product_id=row.id,
                name=row.name,
                sku=row.sku,
                stock_quantity=row.stock_quantity,
                min_stock=row.min_stock,
            )
            for row in await repo.stock_alerts()
        ],
    )


async def purchases_report(uow: UnitOfWork, p: Period) -> PurchasesReport:
    rows = await ReportRepository(uow.session).purchases_by_supplier(p.date_from, p.date_to)
    suppliers = [
        SupplierPurchases(
            supplier_id=sid, supplier_name=name, receipts_count=count, total_ars=_money(total)
        )
        for sid, name, count, total in rows
    ]
    return PurchasesReport(
        period=p,
        total_ars=_money(sum((s.total_ars for s in suppliers), Decimal(0))),
        suppliers=suppliers,
    )
