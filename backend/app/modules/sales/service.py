"""Reglas de caja y ventas. Cada operación de la API es una unidad de trabajo que confirma aquí.

**Caja.** Una persona abre su caja con un monto inicial, registra ventas e ingresos o retiros
de efectivo, y la cierra contando el efectivo. El sistema calcula el efectivo esperado
(apertura + cobros en efectivo de ventas no anuladas + ingresos − retiros) y guarda la
diferencia. Una persona tiene una sola caja abierta a la vez. Con `cash.all` (administración)
se ven y se cierran las cajas de otros; sin él, solo la propia (`404` para las ajenas, igual
que si no existieran).

**Ventas.** Se registran en la caja abierta de quien vende. El precio sale del producto; los
pagos (efectivo, transferencia, tarjeta, registrados a mano) deben sumar el total exacto. Cada
ítem descuenta stock con un movimiento `sale`: **no se vende sin stock** (`409
insufficient_stock`). Anular (`sales.void`) devuelve el stock y saca la venta de los totales de
la caja; solo se puede mientras esa caja siga abierta, para que un cierre ya hecho no cambie.

Orden de bloqueo de una venta: la caja `FOR SHARE` (no se cierra en el medio), el cliente `FOR
SHARE` (no se borra), el lock de numeración del comercio (serializa las ventas) y los productos
`FOR UPDATE` en orden de id. El cierre de caja toma la caja `FOR UPDATE`: espera a las ventas en
curso y las cuenta.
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
from app.modules.sales.models import (
    CashMovement,
    CashMovementKind,
    CashSession,
    CashSessionStatus,
    Sale,
    SaleItem,
    SalePayment,
    SaleStatus,
)
from app.modules.sales.repository import CashSessionRepository, SaleRepository, SessionTotals
from app.modules.sales.schemas import (
    CashMovementOut,
    CashSessionOut,
    PaymentTotal,
    SaleCreate,
    SaleItemOut,
    SaleOut,
    SalePaymentOut,
    SaleSummary,
)

_CENTS = Decimal("0.01")


# --- Caja -------------------------------------------------------------------------------------


def _session_out(row: CashSession, totals: SessionTotals) -> CashSessionOut:
    expected = (
        row.expected_amount
        if row.expected_amount is not None
        else totals.expected_cash(row.opening_amount)
    )
    difference = (
        (row.counted_amount - row.expected_amount).quantize(_CENTS)
        if row.counted_amount is not None and row.expected_amount is not None
        else None
    )
    return CashSessionOut(
        id=row.id,
        user_id=row.user_id,
        status=CashSessionStatus(row.status),
        opening_amount=row.opening_amount,
        opened_at=row.opened_at,
        closed_at=row.closed_at,
        counted_amount=row.counted_amount,
        expected_amount=row.expected_amount,
        difference=difference,
        closing_notes=row.closing_notes,
        expected_cash=expected,
        sales_count=totals.sales_count,
        sales_total=totals.sales_total,
        voided_count=totals.voided_count,
        payments=[
            PaymentTotal(method=method, amount=amount)
            for method, amount in sorted(totals.payments.items())
        ],
        cash_in=totals.cash_in,
        cash_out=totals.cash_out,
    )


async def _visible_session(
    repo: CashSessionRepository,
    session_id: UUID,
    actor: UUID,
    *,
    see_all: bool,
    lock: bool = False,
) -> CashSession:
    """La caja si existe y quien pregunta puede verla; si no, `404 cash_session_not_found`."""
    row = await repo.get(session_id, lock="update" if lock else None)
    if row is None or (row.user_id != actor and not see_all):
        raise NotFound("cash_session_not_found")
    return row


async def open_session(uow: UnitOfWork, actor: UUID, opening_amount: Decimal) -> CashSessionOut:
    """Abre la caja de `actor`. `409 cash_session_already_open` si ya tiene una abierta."""
    repo = CashSessionRepository(uow.session)
    if await repo.open_for_user(actor) is not None:
        raise Conflict("cash_session_already_open")
    row = CashSession(
        tenant_id=uow.tenant_id,
        user_id=actor,
        status=CashSessionStatus.open.value,
        opening_amount=opening_amount,
    )
    try:
        await repo.add(row)  # el índice único resuelve la carrera de dos aperturas a la vez
    except DuplicateKey as exc:
        raise Conflict("cash_session_already_open") from exc
    await audit_event(
        uow,
        "cash_session.opened",
        "cash_session",
        row.id,
        {"opening_amount": str(opening_amount)},
    )
    out = _session_out(row, await repo.totals(row.id))
    await uow.commit()
    return out


async def current_session(uow: UnitOfWork, actor: UUID) -> CashSessionOut:
    """La caja abierta de `actor`, con su resumen. `404 cash_session_not_found` si no tiene."""
    repo = CashSessionRepository(uow.session)
    row = await repo.open_for_user(actor)
    if row is None:
        raise NotFound("cash_session_not_found")
    return _session_out(row, await repo.totals(row.id))


async def get_session(
    uow: UnitOfWork, session_id: UUID, actor: UUID, *, see_all: bool
) -> CashSessionOut:
    repo = CashSessionRepository(uow.session)
    row = await _visible_session(repo, session_id, actor, see_all=see_all)
    return _session_out(row, await repo.totals(row.id))


async def list_sessions(
    uow: UnitOfWork,
    params: PageParams,
    actor: UUID,
    *,
    see_all: bool,
    status: CashSessionStatus | None,
) -> Page[CashSessionOut]:
    repo = CashSessionRepository(uow.session)
    rows, total = await repo.list(params, user_id=None if see_all else actor, status=status)
    return Page[CashSessionOut](
        items=[_session_out(row, await repo.totals(row.id)) for row in rows],
        total=total,
        page=params.page,
        page_size=params.page_size,
    )


async def add_cash_movement(
    uow: UnitOfWork,
    actor: UUID,
    session_id: UUID,
    kind: CashMovementKind,
    amount: Decimal,
    reason: str,
    *,
    see_all: bool,
) -> CashMovementOut:
    """Ingreso o retiro de efectivo en una caja abierta.

    `409 cash_session_closed` si ya se cerró; `409 insufficient_cash` si un retiro supera el
    efectivo esperado (no puede salir plata que no hay).
    """
    repo = CashSessionRepository(uow.session)
    row = await _visible_session(repo, session_id, actor, see_all=see_all, lock=True)
    if row.status != CashSessionStatus.open:
        raise Conflict("cash_session_closed")
    if kind == CashMovementKind.cash_out:
        available = (await repo.totals(row.id)).expected_cash(row.opening_amount)
        if amount > available:
            raise Conflict("insufficient_cash")
    movement = CashMovement(
        tenant_id=uow.tenant_id,
        session_id=row.id,
        kind=CashMovementKind(kind).value,
        amount=amount,
        reason=reason,
        created_by=actor,
    )
    await repo.add_movement(movement)
    await audit_event(
        uow,
        f"cash_session.{CashMovementKind(kind).value}",
        "cash_session",
        row.id,
        {"movement_id": str(movement.id), "amount": str(amount)},
    )
    out = CashMovementOut.model_validate(movement)
    await uow.commit()
    return out


async def list_cash_movements(
    uow: UnitOfWork, session_id: UUID, actor: UUID, *, see_all: bool
) -> list[CashMovementOut]:
    repo = CashSessionRepository(uow.session)
    row = await _visible_session(repo, session_id, actor, see_all=see_all)
    return [CashMovementOut.model_validate(m) for m in await repo.list_movements(row.id)]


async def close_session(
    uow: UnitOfWork,
    actor: UUID,
    session_id: UUID,
    counted_amount: Decimal,
    notes: str | None,
    *,
    see_all: bool,
) -> CashSessionOut:
    """Cierra la caja: fija el efectivo esperado y guarda lo contado. `409
    cash_session_closed` si ya estaba cerrada."""
    repo = CashSessionRepository(uow.session)
    row = await _visible_session(repo, session_id, actor, see_all=see_all, lock=True)
    if row.status != CashSessionStatus.open:
        raise Conflict("cash_session_closed")
    totals = await repo.totals(row.id)
    expected = totals.expected_cash(row.opening_amount)
    row.status = CashSessionStatus.closed.value
    row.closed_at = utcnow()
    row.counted_amount = counted_amount
    row.expected_amount = expected
    row.closing_notes = notes
    await repo.flush()
    await audit_event(
        uow,
        "cash_session.closed",
        "cash_session",
        row.id,
        {
            "expected_amount": str(expected),
            "counted_amount": str(counted_amount),
            "difference": str((counted_amount - expected).quantize(_CENTS)),
            "closed_by_owner": row.user_id == actor,
        },
    )
    out = _session_out(row, totals)
    await uow.commit()
    return out


# --- Ventas -----------------------------------------------------------------------------------


def _line_total(quantity: Decimal, unit_price: Decimal) -> Decimal:
    return (quantity * unit_price).quantize(_CENTS, rounding=ROUND_HALF_UP)


async def _sale_out(repo: SaleRepository, sale: Sale) -> SaleOut:
    items = await repo.items(sale.id)
    payments = await repo.payments(sale.id)
    return SaleOut(
        **SaleSummary.model_validate(sale).model_dump(),
        voided_by=sale.voided_by,
        void_reason=sale.void_reason,
        items=[SaleItemOut.model_validate(i) for i in items],
        payments=[SalePaymentOut.model_validate(p) for p in payments],
    )


async def create_sale(uow: UnitOfWork, actor: UUID, data: SaleCreate) -> SaleOut:
    """Registra una venta en la caja abierta de `actor` y confirma.

    `409 cash_session_required` (no tiene caja abierta); `422 duplicate_product` (un producto
    en dos ítems); `422 duplicate_payment_method`; `404 product_not_found`; `404
    customer_not_found`; `409 product_not_available` (inactivo); `409 insufficient_stock`;
    `422 payments_mismatch` (los pagos no suman el total).
    """
    product_ids = [item.product_id for item in data.items]
    if len(set(product_ids)) != len(product_ids):
        raise Invalid("duplicate_product")
    methods = [payment.method for payment in data.payments]
    if len(set(methods)) != len(methods):
        raise Invalid("duplicate_payment_method")

    cash = await CashSessionRepository(uow.session).open_for_user(actor, lock="share")
    if cash is None:
        raise Conflict("cash_session_required")
    if data.customer_id is not None and not await parties_service.customer_exists(
        uow, data.customer_id, lock="share"
    ):
        raise NotFound("customer_not_found")

    repo = SaleRepository(uow.session)
    await repo.lock_numbering(uow.tenant_id)

    # Productos bloqueados en orden de id: precio y saldo vigentes hasta confirmar.
    products = {
        pid: await catalog_service.get_product_for_update(uow, pid) for pid in sorted(product_ids)
    }
    items: list[SaleItem] = []
    for position, item in enumerate(data.items):
        product = products[item.product_id]
        items.append(
            SaleItem(
                tenant_id=uow.tenant_id,
                position=position,
                product_id=product.id,
                product_name=product.name,
                product_sku=product.sku,
                quantity=item.quantity,
                unit_price=product.sale_price,
                line_total=_line_total(item.quantity, product.sale_price),
            )
        )
    total = sum((i.line_total for i in items), Decimal(0)).quantize(_CENTS)
    paid = sum((p.amount for p in data.payments), Decimal(0)).quantize(_CENTS)
    if paid != total:
        raise Invalid("payments_mismatch")

    sale = Sale(
        tenant_id=uow.tenant_id,
        number=await repo.next_number(),
        cash_session_id=cash.id,
        customer_id=data.customer_id,
        status=SaleStatus.completed.value,
        total=total,
        created_by=actor,
    )
    payments = [
        SalePayment(tenant_id=uow.tenant_id, method=p.method.value, amount=p.amount)
        for p in data.payments
    ]
    await repo.add(sale, items, payments)
    # Descuenta el stock en el mismo orden de bloqueo; sin stock suficiente, toda la venta se
    # revierte.
    for line in sorted(items, key=lambda i: i.product_id):
        await inventory_service.record_sale_movement(
            uow, actor, line.product_id, line.quantity, sale.id
        )
    await audit_event(
        uow,
        "sale.created",
        "sale",
        sale.id,
        {
            "number": sale.number,
            "total": str(total),
            "items": len(items),
            "payments": {p.method: str(p.amount) for p in payments},
        },
    )
    out = await _sale_out(repo, sale)
    await uow.commit()
    return out


async def _visible_sale(
    repo: SaleRepository, sale_id: UUID, actor: UUID, *, see_all: bool, lock: bool = False
) -> Sale:
    sale = await repo.get(sale_id, lock="update" if lock else None)
    if sale is None or (sale.created_by != actor and not see_all):
        raise NotFound("sale_not_found")
    return sale


async def get_sale(uow: UnitOfWork, sale_id: UUID, actor: UUID, *, see_all: bool) -> SaleOut:
    repo = SaleRepository(uow.session)
    return await _sale_out(repo, await _visible_sale(repo, sale_id, actor, see_all=see_all))


async def list_sales(
    uow: UnitOfWork,
    params: PageParams,
    actor: UUID,
    *,
    see_all: bool,
    cash_session_id: UUID | None,
    status: SaleStatus | None,
) -> Page[SaleSummary]:
    rows, total = await SaleRepository(uow.session).list(
        params,
        created_by=None if see_all else actor,
        cash_session_id=cash_session_id,
        status=status,
    )
    return Page[SaleSummary](
        items=[SaleSummary.model_validate(r) for r in rows],
        total=total,
        page=params.page,
        page_size=params.page_size,
    )


async def void_sale(uow: UnitOfWork, actor: UUID, sale_id: UUID, reason: str) -> SaleOut:
    """Anula la venta: devuelve el stock y la saca de los totales de su caja.

    `404 sale_not_found`; `409 sale_already_voided`; `409 cash_session_closed` (su caja ya se
    cerró: el cierre no debe cambiar después).
    """
    repo = SaleRepository(uow.session)
    sale = await _visible_sale(repo, sale_id, actor, see_all=True, lock=True)
    if sale.status != SaleStatus.completed:
        raise Conflict("sale_already_voided")
    cash = await CashSessionRepository(uow.session).get(sale.cash_session_id, lock="share")
    if cash is None or cash.status != CashSessionStatus.open:
        raise Conflict("cash_session_closed")

    items = await repo.items(sale.id)
    for item in sorted(items, key=lambda i: i.product_id):
        await inventory_service.record_sale_void_movement(
            uow, actor, item.product_id, item.quantity, sale.id
        )
    sale.status = SaleStatus.voided.value
    sale.voided_at = utcnow()
    sale.voided_by = actor
    sale.void_reason = reason
    await repo.flush()
    await audit_event(
        uow,
        "sale.voided",
        "sale",
        sale.id,
        {"number": sale.number, "total": str(sale.total), "reason": reason},
    )
    out = await _sale_out(repo, sale)
    await uow.commit()
    return out
