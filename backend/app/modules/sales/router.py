"""HTTP de caja y ventas.

Permisos: abrir, operar y cerrar la propia caja, y vender, con `cash.own` / `sales.create`
(cajero, administrador y dueño). Ver y cerrar cajas ajenas y ver ventas de otros: `cash.all`.
Anular ventas: `sales.void` (no el cajero).
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status

from app.core.pagination import Page, PageParams
from app.core.permissions import Permission
from app.modules.identity.deps import Principal, UowDep, require
from app.modules.sales import service
from app.modules.sales.models import CashSessionStatus, SaleStatus
from app.modules.sales.schemas import (
    CashMovementCreate,
    CashMovementOut,
    CashSessionClose,
    CashSessionOpen,
    CashSessionOut,
    SaleCreate,
    SaleOut,
    SaleSummary,
    SaleVoid,
)

router = APIRouter()
cash = APIRouter(prefix="/cash-sessions", tags=["cash"])
sales = APIRouter(prefix="/sales", tags=["sales"])

CashOwn = Depends(require(Permission.cash_own))
Sell = Depends(require(Permission.sales_create))
Void = Depends(require(Permission.sales_void))


def _see_all(principal: Principal) -> bool:
    return Permission.cash_all in principal.permissions


# --- Caja -------------------------------------------------------------------------------------


@cash.post("", response_model=CashSessionOut, status_code=status.HTTP_201_CREATED)
async def open_session(
    body: CashSessionOpen, principal: Annotated[Principal, CashOwn], uow: UowDep
) -> CashSessionOut:
    return await service.open_session(uow, principal.user_id, body.opening_amount)


@cash.get("/current", response_model=CashSessionOut)
async def current_session(principal: Annotated[Principal, CashOwn], uow: UowDep) -> CashSessionOut:
    """La caja abierta de quien consulta; `404 cash_session_not_found` si no tiene."""
    return await service.current_session(uow, principal.user_id)


@cash.get("", response_model=Page[CashSessionOut])
async def list_sessions(
    principal: Annotated[Principal, CashOwn],
    uow: UowDep,
    params: Annotated[PageParams, Depends()],
    status_filter: Annotated[CashSessionStatus | None, Query(alias="status")] = None,
) -> Page[CashSessionOut]:
    """Cajas de la más nueva a la más vieja: las propias, o todas con `cash.all`."""
    return await service.list_sessions(
        uow, params, principal.user_id, see_all=_see_all(principal), status=status_filter
    )


@cash.get("/{session_id}", response_model=CashSessionOut)
async def get_session(
    session_id: UUID, principal: Annotated[Principal, CashOwn], uow: UowDep
) -> CashSessionOut:
    return await service.get_session(
        uow, session_id, principal.user_id, see_all=_see_all(principal)
    )


@cash.post("/{session_id}/close", response_model=CashSessionOut)
async def close_session(
    session_id: UUID,
    body: CashSessionClose,
    principal: Annotated[Principal, CashOwn],
    uow: UowDep,
) -> CashSessionOut:
    return await service.close_session(
        uow,
        principal.user_id,
        session_id,
        body.counted_amount,
        body.notes,
        see_all=_see_all(principal),
    )


@cash.get("/{session_id}/movements", response_model=list[CashMovementOut])
async def list_cash_movements(
    session_id: UUID, principal: Annotated[Principal, CashOwn], uow: UowDep
) -> list[CashMovementOut]:
    return await service.list_cash_movements(
        uow, session_id, principal.user_id, see_all=_see_all(principal)
    )


@cash.post(
    "/{session_id}/movements",
    response_model=CashMovementOut,
    status_code=status.HTTP_201_CREATED,
)
async def add_cash_movement(
    session_id: UUID,
    body: CashMovementCreate,
    principal: Annotated[Principal, CashOwn],
    uow: UowDep,
) -> CashMovementOut:
    return await service.add_cash_movement(
        uow,
        principal.user_id,
        session_id,
        body.kind,
        body.amount,
        body.reason,
        see_all=_see_all(principal),
    )


# --- Ventas -----------------------------------------------------------------------------------


@sales.post("", response_model=SaleOut, status_code=status.HTTP_201_CREATED)
async def create_sale(
    body: SaleCreate, principal: Annotated[Principal, Sell], uow: UowDep
) -> SaleOut:
    return await service.create_sale(uow, principal.user_id, body)


@sales.get("", response_model=Page[SaleSummary])
async def list_sales(
    principal: Annotated[Principal, Sell],
    uow: UowDep,
    params: Annotated[PageParams, Depends()],
    cash_session_id: UUID | None = None,
    status_filter: Annotated[SaleStatus | None, Query(alias="status")] = None,
) -> Page[SaleSummary]:
    """Ventas de la más nueva a la más vieja: las propias, o todas con `cash.all`."""
    return await service.list_sales(
        uow,
        params,
        principal.user_id,
        see_all=_see_all(principal),
        cash_session_id=cash_session_id,
        status=status_filter,
    )


@sales.get("/{sale_id}", response_model=SaleOut)
async def get_sale(sale_id: UUID, principal: Annotated[Principal, Sell], uow: UowDep) -> SaleOut:
    """La venta con sus ítems y pagos: los datos del ticket interno (no fiscal)."""
    return await service.get_sale(uow, sale_id, principal.user_id, see_all=_see_all(principal))


@sales.post("/{sale_id}/void", response_model=SaleOut)
async def void_sale(
    sale_id: UUID, body: SaleVoid, principal: Annotated[Principal, Void], uow: UowDep
) -> SaleOut:
    return await service.void_sale(uow, principal.user_id, sale_id, body.reason)


router.include_router(cash)
router.include_router(sales)
