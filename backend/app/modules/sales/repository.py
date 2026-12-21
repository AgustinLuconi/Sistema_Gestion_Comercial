"""Consultas y escrituras de cajas y ventas. Cada repositorio trabaja dentro de la transacción
de la unidad de trabajo; el aislamiento por comercio lo da RLS."""

from dataclasses import dataclass
from decimal import Decimal
from uuid import UUID

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.pagination import PageParams, paginate, total_count
from app.core.persistence import RowLock, flush_unique, with_row_lock
from app.modules.sales.models import (
    OPEN_SESSION_INDEX,
    SALE_NUMBER_CONSTRAINT,
    CashMovement,
    CashMovementKind,
    CashSession,
    CashSessionStatus,
    PaymentMethod,
    Sale,
    SaleItem,
    SalePayment,
    SaleStatus,
)


@dataclass(frozen=True)
class SessionTotals:
    """Lo que pasó en una caja: ventas no anuladas, anuladas, cobros por medio y movimientos."""

    sales_count: int
    sales_total: Decimal
    voided_count: int
    payments: dict[PaymentMethod, Decimal]
    cash_in: Decimal
    cash_out: Decimal

    def expected_cash(self, opening: Decimal) -> Decimal:
        cash = self.payments.get(PaymentMethod.cash, Decimal(0))
        return (opening + cash + self.cash_in - self.cash_out).quantize(Decimal("0.01"))


class CashSessionRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def add(self, cash_session: CashSession) -> None:
        self.session.add(cash_session)
        await flush_unique(self.session, {OPEN_SESSION_INDEX})

    async def flush(self) -> None:
        await self.session.flush()

    async def get(self, session_id: UUID, *, lock: RowLock | None = None) -> CashSession | None:
        stmt = select(CashSession).where(CashSession.id == session_id)
        return await self.session.scalar(with_row_lock(stmt, lock))

    async def open_for_user(
        self, user_id: UUID, *, lock: RowLock | None = None
    ) -> CashSession | None:
        stmt = select(CashSession).where(
            CashSession.user_id == user_id, CashSession.status == CashSessionStatus.open
        )
        return await self.session.scalar(with_row_lock(stmt, lock))

    async def add_movement(self, movement: CashMovement) -> None:
        self.session.add(movement)
        await self.session.flush()

    async def totals(self, session_id: UUID) -> SessionTotals:
        sales = (
            await self.session.execute(
                select(
                    func.count().filter(Sale.status == SaleStatus.completed),
                    func.coalesce(
                        func.sum(Sale.total).filter(Sale.status == SaleStatus.completed), 0
                    ),
                    func.count().filter(Sale.status == SaleStatus.voided),
                ).where(Sale.cash_session_id == session_id)
            )
        ).one()
        payments = (
            await self.session.execute(
                select(SalePayment.method, func.sum(SalePayment.amount))
                .join(Sale, Sale.id == SalePayment.sale_id)
                .where(Sale.cash_session_id == session_id, Sale.status == SaleStatus.completed)
                .group_by(SalePayment.method)
            )
        ).all()
        moves = (
            await self.session.execute(
                select(CashMovement.kind, func.sum(CashMovement.amount))
                .where(CashMovement.session_id == session_id)
                .group_by(CashMovement.kind)
            )
        ).all()
        by_kind = {CashMovementKind(kind): Decimal(total) for kind, total in moves}
        return SessionTotals(
            sales_count=int(sales[0]),
            sales_total=Decimal(sales[1]),
            voided_count=int(sales[2]),
            payments={PaymentMethod(method): Decimal(total) for method, total in payments},
            cash_in=by_kind.get(CashMovementKind.cash_in, Decimal(0)),
            cash_out=by_kind.get(CashMovementKind.cash_out, Decimal(0)),
        )

    async def list_movements(self, session_id: UUID) -> list[CashMovement]:
        stmt = (
            select(CashMovement)
            .where(CashMovement.session_id == session_id)
            .order_by(CashMovement.created_at, CashMovement.id)
        )
        return list((await self.session.scalars(stmt)).all())

    async def list(
        self, params: PageParams, *, user_id: UUID | None, status: CashSessionStatus | None
    ) -> tuple[list[CashSession], int]:
        """Cajas de la más nueva a la más vieja, opcionalmente de una persona o en un estado."""
        stmt = select(CashSession)
        if user_id is not None:
            stmt = stmt.where(CashSession.user_id == user_id)
        if status is not None:
            stmt = stmt.where(CashSession.status == status)
        stmt = stmt.order_by(CashSession.opened_at.desc(), CashSession.id.desc())
        items = list((await self.session.scalars(paginate(stmt, params))).all())
        return items, await total_count(self.session, stmt)


class SaleRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def lock_numbering(self, tenant_id: UUID) -> None:
        """Serializa las altas de ventas del comercio hasta el fin de la transacción.

        Así el número de ticket es correlativo y dos ventas simultáneas no chocan; además, como
        cada venta toma este lock antes de bloquear sus productos, dos ventas no se bloquean
        mutuamente (sin deadlocks entre ventas).
        """
        await self.session.execute(
            text("select pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": f"sales:{tenant_id}"},
        )

    async def next_number(self) -> int:
        current = await self.session.scalar(select(func.coalesce(func.max(Sale.number), 0)))
        return int(current or 0) + 1

    async def add(self, sale: Sale, items: list[SaleItem], payments: list[SalePayment]) -> None:
        self.session.add(sale)
        await flush_unique(self.session, {SALE_NUMBER_CONSTRAINT})
        for item in items:
            item.sale_id = sale.id
        for payment in payments:
            payment.sale_id = sale.id
        self.session.add_all([*items, *payments])
        await self.session.flush()

    async def flush(self) -> None:
        await self.session.flush()

    async def get(self, sale_id: UUID, *, lock: RowLock | None = None) -> Sale | None:
        stmt = select(Sale).where(Sale.id == sale_id)
        return await self.session.scalar(with_row_lock(stmt, lock))

    async def items(self, sale_id: UUID) -> list[SaleItem]:
        stmt = select(SaleItem).where(SaleItem.sale_id == sale_id).order_by(SaleItem.position)
        return list((await self.session.scalars(stmt)).all())

    async def payments(self, sale_id: UUID) -> list[SalePayment]:
        stmt = (
            select(SalePayment).where(SalePayment.sale_id == sale_id).order_by(SalePayment.method)
        )
        return list((await self.session.scalars(stmt)).all())

    async def list(
        self,
        params: PageParams,
        *,
        created_by: UUID | None,
        cash_session_id: UUID | None,
        status: SaleStatus | None,
    ) -> tuple[list[Sale], int]:
        """Ventas de la más nueva a la más vieja."""
        stmt = select(Sale)
        if created_by is not None:
            stmt = stmt.where(Sale.created_by == created_by)
        if cash_session_id is not None:
            stmt = stmt.where(Sale.cash_session_id == cash_session_id)
        if status is not None:
            stmt = stmt.where(Sale.status == status)
        stmt = stmt.order_by(Sale.number.desc())
        items = list((await self.session.scalars(paginate(stmt, params))).all())
        return items, await total_count(self.session, stmt)
