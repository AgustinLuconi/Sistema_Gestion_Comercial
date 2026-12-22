"""HTTP de compras: órdenes de compra y su recepción. Todo con `purchasing.manage`
(administración y dueño; el cajero no)."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status

from app.core.pagination import Page, PageParams
from app.core.permissions import Permission
from app.modules.identity.deps import Principal, UowDep, require
from app.modules.purchasing import service
from app.modules.purchasing.models import OrderStatus
from app.modules.purchasing.schemas import (
    OrderCancel,
    OrderCreate,
    OrderOut,
    OrderSummary,
    OrderUpdate,
    ReceiptCreate,
)

router = APIRouter(prefix="/purchase-orders", tags=["purchasing"])

Manage = Depends(require(Permission.purchasing_manage))


@router.post("", response_model=OrderOut, status_code=status.HTTP_201_CREATED)
async def create_order(
    body: OrderCreate, principal: Annotated[Principal, Manage], uow: UowDep
) -> OrderOut:
    """Orden nueva, en borrador."""
    return await service.create_order(uow, principal.user_id, body)


@router.get("", response_model=Page[OrderSummary])
async def list_orders(
    _: Annotated[Principal, Manage],
    uow: UowDep,
    params: Annotated[PageParams, Depends()],
    supplier_id: UUID | None = None,
    status_filter: Annotated[OrderStatus | None, Query(alias="status")] = None,
) -> Page[OrderSummary]:
    """Órdenes de la más nueva a la más vieja."""
    return await service.list_orders(uow, params, status=status_filter, supplier_id=supplier_id)


@router.get("/{order_id}", response_model=OrderOut)
async def get_order(order_id: UUID, _: Annotated[Principal, Manage], uow: UowDep) -> OrderOut:
    """La orden con sus ítems (cuánto falta recibir de cada uno) y sus recepciones."""
    return await service.get_order(uow, order_id)


@router.patch("/{order_id}", response_model=OrderOut)
async def update_order(
    order_id: UUID, body: OrderUpdate, principal: Annotated[Principal, Manage], uow: UowDep
) -> OrderOut:
    """Cambia un borrador; `items` reemplaza la lista completa."""
    return await service.update_order(uow, principal.user_id, order_id, body)


@router.post("/{order_id}/send", response_model=OrderOut)
async def send_order(
    order_id: UUID, principal: Annotated[Principal, Manage], uow: UowDep
) -> OrderOut:
    """Marca el borrador como enviado al proveedor: desde ahí no se edita."""
    return await service.send_order(uow, principal.user_id, order_id)


@router.post("/{order_id}/cancel", response_model=OrderOut)
async def cancel_order(
    order_id: UUID, body: OrderCancel, principal: Annotated[Principal, Manage], uow: UowDep
) -> OrderOut:
    return await service.cancel_order(uow, principal.user_id, order_id, body.reason)


@router.post("/{order_id}/receipts", response_model=OrderOut, status_code=status.HTTP_201_CREATED)
async def receive_order(
    order_id: UUID, body: ReceiptCreate, principal: Annotated[Principal, Manage], uow: UowDep
) -> OrderOut:
    """Registra lo que llegó: suma stock y, por línea, puede actualizar el costo."""
    return await service.receive_order(uow, principal.user_id, order_id, body)
