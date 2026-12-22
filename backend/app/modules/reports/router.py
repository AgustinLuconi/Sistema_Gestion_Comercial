"""HTTP de reportes. Todo con `reports.view` (administración y dueño; el cajero no)."""

from dataclasses import dataclass
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query

from app.core.permissions import Permission
from app.modules.identity.deps import Principal, UowDep, require
from app.modules.reports import service
from app.modules.reports.schemas import (
    InventoryReport,
    Period,
    PurchasesReport,
    SalesReport,
    TopProductsReport,
)

router = APIRouter(prefix="/reports", tags=["reports"])

View = Depends(require(Permission.reports_view))


@dataclass(frozen=True)
class PeriodQuery:
    """Por defecto, los últimos 30 días hasta hoy. Se valida dentro de cada endpoint, después de
    los permisos: `422 invalid_period` / `period_too_long` (más de 366 días)."""

    date_from: Annotated[date | None, Query(description="Desde (inclusive).")] = None
    date_to: Annotated[date | None, Query(description="Hasta (inclusive).")] = None

    def resolve(self) -> Period:
        return service.period(self.date_from, self.date_to)


PeriodDep = Annotated[PeriodQuery, Depends()]


@router.get("/sales", response_model=SalesReport)
async def sales_report(_: Annotated[Principal, View], uow: UowDep, p: PeriodDep) -> SalesReport:
    """Total vendido, ticket promedio, anuladas, cobros por medio y ventas por día."""
    return await service.sales_report(uow, p.resolve())


@router.get("/top-products", response_model=TopProductsReport)
async def top_products(
    _: Annotated[Principal, View],
    uow: UowDep,
    p: PeriodDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 10,
    order_by: Literal["total", "quantity"] = "total",
) -> TopProductsReport:
    """Los productos más vendidos del período, por plata o por cantidad."""
    return await service.top_products(uow, p.resolve(), limit=limit, by_total=order_by == "total")


@router.get("/inventory", response_model=InventoryReport)
async def inventory_report(_: Annotated[Principal, View], uow: UowDep) -> InventoryReport:
    """Cuánto vale el stock hoy y qué productos están sin stock o bajo el mínimo."""
    return await service.inventory_report(uow)


@router.get("/purchases", response_model=PurchasesReport)
async def purchases_report(
    _: Annotated[Principal, View], uow: UowDep, p: PeriodDep
) -> PurchasesReport:
    """Lo recibido de cada proveedor en el período, en pesos."""
    return await service.purchases_report(uow, p.resolve())
