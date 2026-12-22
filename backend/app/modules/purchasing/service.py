"""Reglas de compras. Cada operación de la API es una unidad de trabajo que confirma aquí.

**Orden de compra.** Se arma en borrador (`draft`) con un proveedor, la moneda (pesos o dólares,
con el tipo de cambio cargado a mano) y los productos con cantidad y costo unitario en esa
moneda. Mientras es borrador se edita; al enviarla (`sent`) queda fija. Se cancela con un motivo
desde borrador, enviada o parcialmente recibida (lo ya recibido no se deshace).

**Recepción.** Sobre una orden enviada se registra lo que llegó, por ítem y sin pasar lo
pendiente. Cada línea suma stock con un movimiento `purchase_receipt`. Con `update_cost`, el
costo del producto pasa a ser el de la orden en pesos (costo × tipo de cambio) y se recalcula el
precio de venta. Cuando todo llegó, la orden queda `received`; si no, `partially_received`.

Orden de bloqueo: la orden `FOR UPDATE` (todo cambio de la orden y sus ítems pasa por ahí) y, en
la recepción, los productos `FOR UPDATE` en orden de id (como las ventas).
"""

from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID

from app.core.audit import audit_event
from app.core.clock import utcnow
from app.core.errors import Conflict, Invalid, NotFound
from app.core.pagination import Page, PageParams
from app.core.persistence import DuplicateKey
from app.core.uow import UnitOfWork
from app.modules.catalog import service as catalog_service
from app.modules.inventory import service as inventory_service
from app.modules.parties import service as parties_service
from app.modules.purchasing.models import (
    Currency,
    OrderStatus,
    PurchaseOrder,
    PurchaseOrderItem,
    PurchaseReceipt,
    PurchaseReceiptItem,
)
from app.modules.purchasing.repository import PurchaseOrderRepository, PurchaseReceiptRepository
from app.modules.purchasing.schemas import (
    OrderCreate,
    OrderItemIn,
    OrderItemOut,
    OrderOut,
    OrderSummary,
    OrderUpdate,
    ReceiptCreate,
    ReceiptItemOut,
    ReceiptOut,
)

_CENTS = Decimal("0.01")
_RATE_ONE = Decimal("1.0000")  # con la escala de la columna, como lo devuelve la base
_OPEN = (OrderStatus.sent, OrderStatus.partially_received)
_CANCELLABLE = (OrderStatus.draft, *_OPEN)


def _money(value: Decimal) -> Decimal:
    return value.quantize(_CENTS, rounding=ROUND_HALF_UP)


def _rate_for(currency: Currency, rate: Decimal | None) -> Decimal:
    """Pesos: siempre 1 (`422 exchange_rate_not_allowed` si mandan otro). Dólares: obligatorio
    (`422 exchange_rate_required`)."""
    if currency == Currency.ARS:
        if rate is not None and rate != 1:
            raise Invalid("exchange_rate_not_allowed")
        return _RATE_ONE
    if rate is None:
        raise Invalid("exchange_rate_required")
    return rate


async def _check_supplier(uow: UnitOfWork, supplier_id: UUID) -> None:
    # FOR SHARE: no se borra mientras se le carga la orden.
    if not await parties_service.supplier_exists(uow, supplier_id, lock="share"):
        raise NotFound("supplier_not_found")


async def _build_items(uow: UnitOfWork, lines: list[OrderItemIn]) -> list[PurchaseOrderItem]:
    """`422 duplicate_product` si un producto aparece dos veces; `404 product_not_found`."""
    ids = [line.product_id for line in lines]
    if len(set(ids)) != len(ids):
        raise Invalid("duplicate_product")
    for product_id in sorted(set(ids)):
        await catalog_service.assert_product_exists(uow, product_id)
    return [
        PurchaseOrderItem(
            tenant_id=uow.tenant_id,
            position=position,
            product_id=line.product_id,
            quantity=line.quantity,
            unit_cost=line.unit_cost,
            received_quantity=Decimal("0.000"),
        )
        for position, line in enumerate(lines)
    ]


def _summary(order: PurchaseOrder, supplier_name: str, raw_total: Decimal) -> OrderSummary:
    return OrderSummary(
        id=order.id,
        number=order.number,
        supplier_id=order.supplier_id,
        supplier_name=supplier_name,
        status=OrderStatus(order.status),
        currency=Currency(order.currency),
        exchange_rate=order.exchange_rate,
        expected_date=order.expected_date,
        total=_money(raw_total),
        total_ars=_money(raw_total * order.exchange_rate),
        created_at=order.created_at,
        sent_at=order.sent_at,
        cancelled_at=order.cancelled_at,
    )


async def _order_out(uow: UnitOfWork, order: PurchaseOrder) -> OrderOut:
    repo = PurchaseOrderRepository(uow.session)
    rows = await repo.items(order.id)
    raw_total = sum((r.item.quantity * r.item.unit_cost for r in rows), Decimal(0))
    receipts = await PurchaseReceiptRepository(uow.session).for_order(order.id)
    return OrderOut(
        **_summary(order, await repo.supplier_name(order.supplier_id), raw_total).model_dump(),
        notes=order.notes,
        cancel_reason=order.cancel_reason,
        created_by=order.created_by,
        updated_at=order.updated_at,
        items=[
            OrderItemOut(
                id=r.item.id,
                position=r.item.position,
                product_id=r.item.product_id,
                product_name=r.product_name,
                product_sku=r.product_sku,
                quantity=r.item.quantity,
                unit_cost=r.item.unit_cost,
                line_total=_money(r.item.quantity * r.item.unit_cost),
                received_quantity=r.item.received_quantity,
                pending_quantity=r.item.quantity - r.item.received_quantity,
            )
            for r in rows
        ],
        receipts=[
            ReceiptOut(
                id=receipt.id,
                received_by=receipt.received_by,
                received_at=receipt.received_at,
                notes=receipt.notes,
                items=[ReceiptItemOut.model_validate(line) for line in lines],
            )
            for receipt, lines in receipts
        ],
    )


async def _get(uow: UnitOfWork, order_id: UUID, *, lock: bool = False) -> PurchaseOrder:
    order = await PurchaseOrderRepository(uow.session).get(
        order_id, lock="update" if lock else None
    )
    if order is None:
        raise NotFound("purchase_order_not_found")
    return order


async def create_order(uow: UnitOfWork, actor: UUID, data: OrderCreate) -> OrderOut:
    """Crea una orden en borrador y confirma.

    `404 supplier_not_found`; `404 product_not_found`; `422 duplicate_product`;
    `422 exchange_rate_required` / `exchange_rate_not_allowed`.
    """
    rate = _rate_for(data.currency, data.exchange_rate)
    await _check_supplier(uow, data.supplier_id)
    items = await _build_items(uow, data.items)
    repo = PurchaseOrderRepository(uow.session)
    await repo.lock_numbering(uow.tenant_id)
    order = PurchaseOrder(
        tenant_id=uow.tenant_id,
        number=await repo.next_number(),
        supplier_id=data.supplier_id,
        status=OrderStatus.draft.value,
        currency=data.currency.value,
        exchange_rate=rate,
        expected_date=data.expected_date,
        notes=data.notes,
        created_by=actor,
    )
    try:
        await repo.add(order)
    except DuplicateKey as exc:  # no debería pasar con el lock de numeración
        raise Conflict("purchase_order_number_taken") from exc
    await repo.replace_items(order.id, items)
    await audit_event(
        uow,
        "purchase_order.created",
        "purchase_order",
        order.id,
        {"number": order.number, "supplier_id": str(order.supplier_id), "items": len(items)},
    )
    out = await _order_out(uow, order)
    await uow.commit()
    return out


async def update_order(uow: UnitOfWork, actor: UUID, order_id: UUID, data: OrderUpdate) -> OrderOut:
    """Cambia un borrador. `409 purchase_order_not_draft` si ya se envió o se canceló. `items`,
    si viene, reemplaza la lista completa."""
    order = await _get(uow, order_id, lock=True)
    if order.status != OrderStatus.draft:
        raise Conflict("purchase_order_not_draft")
    fields = data.model_fields_set
    changed: list[str] = []
    if "supplier_id" in fields and data.supplier_id is not None:
        if data.supplier_id != order.supplier_id:
            await _check_supplier(uow, data.supplier_id)
            order.supplier_id = data.supplier_id
            changed.append("supplier_id")
    if "currency" in fields or "exchange_rate" in fields:
        currency = (
            data.currency
            if "currency" in fields and data.currency is not None
            else Currency(order.currency)
        )
        if "exchange_rate" in fields:
            rate = _rate_for(currency, data.exchange_rate)
        elif currency == Currency.ARS:
            rate = _RATE_ONE
        elif Currency(order.currency) == Currency.USD:
            rate = order.exchange_rate
        else:
            raise Invalid("exchange_rate_required")
        if currency.value != order.currency or rate != order.exchange_rate:
            order.currency = currency.value
            order.exchange_rate = rate
            changed.append("currency")
    if "expected_date" in fields:
        order.expected_date = data.expected_date
        changed.append("expected_date")
    if "notes" in fields:
        order.notes = data.notes
        changed.append("notes")
    repo = PurchaseOrderRepository(uow.session)
    if "items" in fields:
        if data.items is None:
            raise Invalid("items_required")
        await repo.replace_items(order.id, await _build_items(uow, data.items))
        changed.append("items")
    order.updated_at = utcnow()
    await repo.flush()
    if changed:
        await audit_event(
            uow,
            "purchase_order.updated",
            "purchase_order",
            order.id,
            {"number": order.number, "fields": changed},
            actor=actor,
        )
    out = await _order_out(uow, order)
    await uow.commit()
    return out


async def send_order(uow: UnitOfWork, actor: UUID, order_id: UUID) -> OrderOut:
    """Borrador → enviada. `409 purchase_order_not_draft`; `404 supplier_not_found` si el
    proveedor se borró mientras era borrador."""
    order = await _get(uow, order_id, lock=True)
    if order.status != OrderStatus.draft:
        raise Conflict("purchase_order_not_draft")
    await _check_supplier(uow, order.supplier_id)
    now = utcnow()
    order.status = OrderStatus.sent.value
    order.sent_at = now
    order.updated_at = now
    await PurchaseOrderRepository(uow.session).flush()
    await audit_event(
        uow,
        "purchase_order.sent",
        "purchase_order",
        order.id,
        {"number": order.number},
        actor=actor,
    )
    out = await _order_out(uow, order)
    await uow.commit()
    return out


async def cancel_order(uow: UnitOfWork, actor: UUID, order_id: UUID, reason: str) -> OrderOut:
    """Cancela la orden. Lo ya recibido queda en stock. `409 purchase_order_not_cancellable`
    si ya estaba recibida o cancelada."""
    order = await _get(uow, order_id, lock=True)
    if order.status not in _CANCELLABLE:
        raise Conflict("purchase_order_not_cancellable")
    now = utcnow()
    previous = order.status
    order.status = OrderStatus.cancelled.value
    order.cancelled_at = now
    order.cancel_reason = reason
    order.updated_at = now
    await PurchaseOrderRepository(uow.session).flush()
    await audit_event(
        uow,
        "purchase_order.cancelled",
        "purchase_order",
        order.id,
        {"number": order.number, "from": previous, "reason": reason},
        actor=actor,
    )
    out = await _order_out(uow, order)
    await uow.commit()
    return out


async def receive_order(
    uow: UnitOfWork, actor: UUID, order_id: UUID, data: ReceiptCreate
) -> OrderOut:
    """Registra lo que llegó de una orden enviada y confirma.

    `409 purchase_order_not_open` (borrador, recibida o cancelada); `422 duplicate_item`;
    `404 purchase_order_item_not_found` (el ítem no es de esta orden); `422
    quantity_exceeds_pending`; `404 product_not_found` (el producto se borró);
    `422 stock_out_of_range`; `422 invalid_cost` / `sale_price_out_of_range` (con
    `update_cost`).
    """
    order = await _get(uow, order_id, lock=True)
    if order.status not in _OPEN:
        raise Conflict("purchase_order_not_open")
    item_ids = [line.item_id for line in data.lines]
    if len(set(item_ids)) != len(item_ids):
        raise Invalid("duplicate_item")

    repo = PurchaseOrderRepository(uow.session)
    items = {row.item.id: row.item for row in await repo.items(order.id)}
    for line in data.lines:
        item = items.get(line.item_id)
        if item is None:
            raise NotFound("purchase_order_item_not_found")
        if line.quantity > item.quantity - item.received_quantity:
            raise Invalid("quantity_exceeds_pending")

    receipt = PurchaseReceipt(
        tenant_id=uow.tenant_id, order_id=order.id, notes=data.notes, received_by=actor
    )
    lines = [
        PurchaseReceiptItem(
            tenant_id=uow.tenant_id,
            order_item_id=line.item_id,
            product_id=items[line.item_id].product_id,
            quantity=line.quantity,
            cost_updated=False,
        )
        for line in data.lines
    ]
    receipts = PurchaseReceiptRepository(uow.session)
    await receipts.add(receipt)

    wants_cost = {line.item_id for line in data.lines if line.update_cost}
    # Productos en orden de id: el mismo orden de bloqueo que las ventas, sin deadlocks.
    for line in sorted(lines, key=lambda r: r.product_id):
        item = items[line.order_item_id]
        await inventory_service.record_purchase_receipt_movement(
            uow, actor, line.product_id, line.quantity, receipt.id
        )
        item.received_quantity = item.received_quantity + line.quantity
        if line.order_item_id in wants_cost:
            line.cost_updated = await catalog_service.set_cost_from_purchase(
                uow, line.product_id, item.unit_cost * order.exchange_rate
            )

    await receipts.add_items(receipt.id, lines)

    complete = all(i.received_quantity >= i.quantity for i in items.values())
    order.status = (OrderStatus.received if complete else OrderStatus.partially_received).value
    order.updated_at = utcnow()
    await repo.flush()
    await audit_event(
        uow,
        "purchase_order.received",
        "purchase_order",
        order.id,
        {
            "number": order.number,
            "receipt_id": str(receipt.id),
            "lines": {str(line.product_id): str(line.quantity) for line in lines},
            "cost_updated": sorted(str(line.product_id) for line in lines if line.cost_updated),
            "status": order.status,
        },
        actor=actor,
    )
    out = await _order_out(uow, order)
    await uow.commit()
    return out


async def get_order(uow: UnitOfWork, order_id: UUID) -> OrderOut:
    return await _order_out(uow, await _get(uow, order_id))


async def list_orders(
    uow: UnitOfWork,
    params: PageParams,
    *,
    status: OrderStatus | None,
    supplier_id: UUID | None,
) -> Page[OrderSummary]:
    repo = PurchaseOrderRepository(uow.session)
    rows, total = await repo.list(params, status=status, supplier_id=supplier_id)
    totals = await repo.totals([r.id for r in rows])
    names = await repo.supplier_names({r.supplier_id for r in rows})
    return Page[OrderSummary](
        items=[
            _summary(r, names.get(r.supplier_id, ""), totals.get(r.id, Decimal(0))) for r in rows
        ],
        total=total,
        page=params.page,
        page_size=params.page_size,
    )
