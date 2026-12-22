"""Reglas del libro de stock. El saldo del producto lo guarda `catalog`; aquí se decide cada
movimiento y se lo registra junto con el cambio de saldo, en la misma transacción.

Orden de cada movimiento (`_record`): validar la entrada, bloquear el producto (`FOR UPDATE`,
vía `catalog.service.get_product_for_update`), comprobar las reglas con el saldo vigente,
aplicar el delta (`catalog.service.apply_stock_delta`, que rechaza un saldo negativo o un
producto inactivo), guardar el movimiento y auditar. Con el producto bloqueado, los movimientos
simultáneos de un mismo producto se aplican de a uno: ninguno se pierde ni deja saldo negativo.

`record_movement` es una operación de la API y confirma; `record_initial_stock` (alta de
producto), `record_sale_movement` / `record_sale_void_movement` (ventas) y
`record_purchase_receipt_movement` (compras) son para otros módulos y no confirman: lo hace quien
las llama.
"""

from decimal import Decimal
from uuid import UUID

from app.core.audit import audit_event, changed_fields
from app.core.errors import Conflict, Invalid
from app.core.pagination import Page, PageParams
from app.core.uow import UnitOfWork
from app.modules.catalog import service as catalog_service
from app.modules.inventory.models import (
    ADJUSTMENTS,
    OUTBOUND,
    QTY_PLACES,
    REFERENCED,
    ManualMovementKind,
    MovementKind,
    StockMovement,
)
from app.modules.inventory.repository import StockMovementRepository
from app.modules.inventory.schemas import StockMovementOut

_QUANTUM = Decimal(1).scaleb(-QTY_PLACES)


async def record_movement(
    uow: UnitOfWork,
    actor: UUID,
    product_id: UUID,
    kind: ManualMovementKind,
    quantity: Decimal,
    reason: str | None,
) -> StockMovement:
    """Registra un movimiento (`quantity` > 0; el tipo decide el signo) y confirma.

    `404 product_not_found` (no existe, es de otro comercio o está borrado);
    `409 product_not_available` (inactivo); `409 insufficient_stock` (el saldo quedaría
    negativo); `409 initial_not_allowed` (`initial` con el producto ya movido);
    `422 reason_required` (ajuste sin motivo); `422 invalid_quantity`; `422 stock_out_of_range`.
    """
    movement = await _record(uow, actor, product_id, MovementKind(kind), quantity, reason)
    await uow.commit()
    return movement


async def record_initial_stock(
    uow: UnitOfWork, actor: UUID, product_id: UUID, quantity: Decimal
) -> StockMovement | None:
    """Para otros módulos: movimiento `initial` si `quantity` > 0 (con 0, nada). No confirma."""
    if quantity.is_finite() and quantity.is_zero():
        return None
    return await _record(uow, actor, product_id, MovementKind.initial, quantity, None)


async def record_sale_movement(
    uow: UnitOfWork, actor: UUID, product_id: UUID, quantity: Decimal, sale_id: UUID
) -> StockMovement:
    """Para `sales`: salida por venta. `409 insufficient_stock` si no alcanza (no se vende sin
    stock), `409 product_not_available` si está inactivo. No confirma."""
    return await _record(
        uow, actor, product_id, MovementKind.sale, quantity, None, reference=("sale", sale_id)
    )


async def record_sale_void_movement(
    uow: UnitOfWork, actor: UUID, product_id: UUID, quantity: Decimal, sale_id: UUID
) -> StockMovement:
    """Para `sales`: devuelve al stock lo de una venta anulada. Se admite aunque el producto se
    haya desactivado después de la venta (la mercadería volvió igual). No confirma."""
    return await _record(
        uow,
        actor,
        product_id,
        MovementKind.sale_void,
        quantity,
        None,
        reference=("sale", sale_id),
        allow_inactive=True,
    )


async def record_purchase_receipt_movement(
    uow: UnitOfWork, actor: UUID, product_id: UUID, quantity: Decimal, receipt_id: UUID
) -> StockMovement:
    """Para `purchasing`: entrada por la recepción de una compra. Se admite aunque el producto
    esté inactivo (la mercadería llegó igual). No confirma."""
    return await _record(
        uow,
        actor,
        product_id,
        MovementKind.purchase_receipt,
        quantity,
        None,
        reference=("purchase_receipt", receipt_id),
        allow_inactive=True,
    )


async def list_movements(
    uow: UnitOfWork, product_id: UUID, params: PageParams
) -> Page[StockMovementOut]:
    """Historial del producto, del más nuevo al más viejo. `404` si el producto no se ve."""
    await catalog_service.assert_product_exists(uow, product_id)
    items, total = await StockMovementRepository(uow.session).list_for_product(product_id, params)
    return Page[StockMovementOut](
        items=[StockMovementOut.model_validate(i) for i in items],
        total=total,
        page=params.page,
        page_size=params.page_size,
    )


async def _record(
    uow: UnitOfWork,
    actor: UUID,
    product_id: UUID,
    kind: MovementKind,
    quantity: Decimal,
    reason: str | None,
    *,
    reference: tuple[str, UUID] | None = None,
    allow_inactive: bool = False,
) -> StockMovement:
    kind = MovementKind(kind)
    if (kind in REFERENCED) != (reference is not None):
        # Error de programación: la API no ofrece estos tipos (ver `ManualMovementKind`).
        raise ValueError(f"el tipo {kind} exige referencia y los demás no la admiten")
    if not quantity.is_finite() or quantity <= 0 or quantity != quantity.quantize(_QUANTUM):
        raise Invalid("invalid_quantity")
    reason = (reason or "").strip() or None
    if kind in ADJUSTMENTS and reason is None:
        raise Invalid("reason_required")

    # Desde aquí, con el producto bloqueado hasta el fin de la transacción: el saldo leído es el
    # vigente y nadie más lo cambia (ni lo borra o desactiva) hasta confirmar.
    product = await catalog_service.get_product_for_update(uow, product_id)
    old_balance = product.stock_quantity
    repo = StockMovementRepository(uow.session)
    if kind == MovementKind.initial and await repo.any_for_product(product_id):
        raise Conflict("initial_not_allowed")

    delta = (-quantity if kind in OUTBOUND else quantity).quantize(_QUANTUM)
    new_balance = await catalog_service.apply_stock_delta(
        uow, product_id, delta, allow_inactive=allow_inactive
    )
    movement = StockMovement(
        tenant_id=uow.tenant_id,
        product_id=product_id,
        kind=kind.value,
        quantity=delta,
        balance_after=new_balance,
        reason=reason,
        reference_type=reference[0] if reference else None,
        reference_id=reference[1] if reference else None,
        created_by=actor,
    )
    await repo.add(movement)
    if reference is not None:
        # La auditoría la registra el documento que originó el movimiento (por ejemplo, la venta).
        return movement
    await audit_event(
        uow,
        "stock.adjusted",
        "product",
        product_id,
        {
            "movement_id": str(movement.id),
            "kind": kind.value,
            "quantity": str(delta),
            "reason": reason,
            **changed_fields(
                {"stock_quantity": old_balance}, {"stock_quantity": new_balance}, ["stock_quantity"]
            ),
        },
        actor=actor,
    )
    return movement
