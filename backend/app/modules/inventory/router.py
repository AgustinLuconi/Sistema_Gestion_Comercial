"""HTTP de movimientos de stock: ambos endpoints exigen `catalog.manage` (el cajero no ve el
historial ni registra ajustes)."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status

from app.core.pagination import Page, PageParams
from app.core.permissions import Permission
from app.modules.identity.deps import Principal, UowDep, require
from app.modules.inventory import service
from app.modules.inventory.schemas import StockMovementCreate, StockMovementOut

router = APIRouter(prefix="/products/{product_id}/stock-movements", tags=["inventory"])

Manage = Depends(require(Permission.catalog_manage))


@router.post("", response_model=StockMovementOut, status_code=status.HTTP_201_CREATED)
async def record_movement(
    product_id: UUID,
    body: StockMovementCreate,
    principal: Annotated[Principal, Manage],
    uow: UowDep,
) -> StockMovementOut:
    movement = await service.record_movement(
        uow, principal.user_id, product_id, body.kind, body.quantity, body.reason
    )
    return StockMovementOut.model_validate(movement)


@router.get("", response_model=Page[StockMovementOut])
async def list_movements(
    product_id: UUID,
    _: Annotated[Principal, Manage],
    uow: UowDep,
    params: Annotated[PageParams, Depends()],
) -> Page[StockMovementOut]:
    return await service.list_movements(uow, product_id, params)
