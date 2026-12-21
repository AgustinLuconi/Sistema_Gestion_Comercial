"""Sesiones de caja, movimientos de caja, ventas, ítems y pagos. RLS, permisos y FK compuestas:
migración `0008_sales`.

- Una persona tiene **una sola caja abierta** por comercio (índice único parcial).
- La venta guarda una copia del nombre, SKU y precio de cada producto: el ticket se puede
  reimprimir igual aunque el producto cambie después.
- La venta no es un comprobante fiscal: emite un ticket interno. La facturación (etapa 5) se
  agregará como entidad aparte, sin tocar estas tablas.
- Dinero de totales y pagos en NUMERIC(14,2); precio unitario NUMERIC(14,4) (como el precio de
  venta del producto) y cantidades NUMERIC(14,3) (como el stock).
"""

import uuid
from datetime import datetime
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base

AMOUNT_DIGITS, AMOUNT_PLACES = 14, 2
PRICE_DIGITS, PRICE_PLACES = 14, 4
QTY_DIGITS, QTY_PLACES = 14, 3
NOTE_MAX = 500
# Copia del producto en el ítem: mismas longitudes que `products.name` y `products.sku`.
PRODUCT_NAME_MAX = 200
SKU_MAX = 64

OPEN_SESSION_INDEX = "uq_cash_sessions_tenant_id_user_id_open"
SALE_NUMBER_CONSTRAINT = "uq_sales_tenant_id_number"


class CashSessionStatus(StrEnum):
    open = "open"
    closed = "closed"


class CashMovementKind(StrEnum):
    """Movimientos manuales de efectivo: ingreso (por ejemplo, cambio) o retiro."""

    cash_in = "cash_in"
    cash_out = "cash_out"


class SaleStatus(StrEnum):
    completed = "completed"
    voided = "voided"


class PaymentMethod(StrEnum):
    """Medios registrados a mano en la caja. Mercado Pago llega en la etapa 6."""

    cash = "cash"
    transfer = "transfer"
    card = "card"


def _in(column: str, values: type[StrEnum]) -> str:
    return f"{column} IN ({', '.join(repr(v.value) for v in values)})"


def _now() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


def _amount(*, nullable: bool = False) -> Mapped[Decimal]:
    return mapped_column(Numeric(AMOUNT_DIGITS, AMOUNT_PLACES), nullable=nullable)


class CashSession(Base):
    __tablename__ = "cash_sessions"
    __table_args__ = (
        CheckConstraint(_in("status", CashSessionStatus), name="status"),
        CheckConstraint("opening_amount >= 0", name="opening_amount_non_negative"),
        CheckConstraint(
            "(status = 'open' AND closed_at IS NULL AND counted_amount IS NULL "
            "AND expected_amount IS NULL) OR "
            "(status = 'closed' AND closed_at IS NOT NULL AND counted_amount IS NOT NULL "
            "AND expected_amount IS NOT NULL)",
            name="close_consistency",
        ),
        CheckConstraint("counted_amount IS NULL OR counted_amount >= 0", name="counted_non_neg"),
        UniqueConstraint("tenant_id", "id", name="uq_cash_sessions_tenant_id_id"),
        Index(
            OPEN_SESSION_INDEX,
            "tenant_id",
            "user_id",
            unique=True,
            postgresql_where=text("status = 'open'"),
        ),
        Index("ix_cash_sessions_tenant_id_opened_at", "tenant_id", "opened_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, server_default=func.gen_random_uuid()
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default="open")
    opening_amount: Mapped[Decimal] = _amount()
    # Al cerrar: lo contado por la persona y lo que el sistema esperaba encontrar en efectivo.
    counted_amount: Mapped[Decimal | None] = _amount(nullable=True)
    expected_amount: Mapped[Decimal | None] = _amount(nullable=True)
    closing_notes: Mapped[str | None] = mapped_column(String(NOTE_MAX))
    opened_at: Mapped[datetime] = _now()
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CashMovement(Base):
    __tablename__ = "cash_movements"
    __table_args__ = (
        CheckConstraint(_in("kind", CashMovementKind), name="kind"),
        CheckConstraint("amount > 0", name="amount_positive"),
        CheckConstraint("btrim(reason) <> ''", name="reason_not_blank"),
        ForeignKeyConstraint(
            ["tenant_id", "session_id"],
            ["cash_sessions.tenant_id", "cash_sessions.id"],
            name="fk_cash_movements_tenant_id_session_id_cash_sessions",
        ),
        Index("ix_cash_movements_tenant_id_session_id", "tenant_id", "session_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, server_default=func.gen_random_uuid()
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    session_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    amount: Mapped[Decimal] = _amount()
    reason: Mapped[str] = mapped_column(String(NOTE_MAX), nullable=False)
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.clock_timestamp()
    )


class Sale(Base):
    __tablename__ = "sales"
    __table_args__ = (
        CheckConstraint(_in("status", SaleStatus), name="status"),
        CheckConstraint("number > 0", name="number_positive"),
        CheckConstraint("total >= 0", name="total_non_negative"),
        CheckConstraint(
            "(status = 'completed' AND voided_at IS NULL AND voided_by IS NULL "
            "AND void_reason IS NULL) OR "
            "(status = 'voided' AND voided_at IS NOT NULL AND voided_by IS NOT NULL "
            "AND btrim(coalesce(void_reason, '')) <> '')",
            name="void_consistency",
        ),
        UniqueConstraint("tenant_id", "id", name="uq_sales_tenant_id_id"),
        UniqueConstraint("tenant_id", "number", name=SALE_NUMBER_CONSTRAINT),
        ForeignKeyConstraint(
            ["tenant_id", "cash_session_id"],
            ["cash_sessions.tenant_id", "cash_sessions.id"],
            name="fk_sales_tenant_id_cash_session_id_cash_sessions",
        ),
        ForeignKeyConstraint(
            ["tenant_id", "customer_id"],
            ["customers.tenant_id", "customers.id"],
            name="fk_sales_tenant_id_customer_id_customers",
        ),
        Index("ix_sales_tenant_id_cash_session_id", "tenant_id", "cash_session_id"),
        Index("ix_sales_tenant_id_created_at", "tenant_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, server_default=func.gen_random_uuid()
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    # Número de ticket del comercio: 1, 2, 3... (sin huecos salvo una transacción revertida).
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    cash_session_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    customer_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default="completed")
    total: Mapped[Decimal] = _amount()
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = _now()
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    voided_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    void_reason: Mapped[str | None] = mapped_column(String(NOTE_MAX))


class SaleItem(Base):
    __tablename__ = "sale_items"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="quantity_positive"),
        CheckConstraint("unit_price >= 0", name="unit_price_non_negative"),
        CheckConstraint("line_total >= 0", name="line_total_non_negative"),
        CheckConstraint("position >= 0", name="position_non_negative"),
        UniqueConstraint("sale_id", "position", name="uq_sale_items_sale_id_position"),
        ForeignKeyConstraint(
            ["tenant_id", "sale_id"],
            ["sales.tenant_id", "sales.id"],
            name="fk_sale_items_tenant_id_sale_id_sales",
        ),
        ForeignKeyConstraint(
            ["tenant_id", "product_id"],
            ["products.tenant_id", "products.id"],
            name="fk_sale_items_tenant_id_product_id_products",
        ),
        Index("ix_sale_items_tenant_id_sale_id", "tenant_id", "sale_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, server_default=func.gen_random_uuid()
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    sale_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    product_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    product_name: Mapped[str] = mapped_column(String(PRODUCT_NAME_MAX), nullable=False)
    product_sku: Mapped[str] = mapped_column(String(SKU_MAX), nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Numeric(QTY_DIGITS, QTY_PLACES), nullable=False)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(PRICE_DIGITS, PRICE_PLACES), nullable=False)
    line_total: Mapped[Decimal] = _amount()


class SalePayment(Base):
    __tablename__ = "sale_payments"
    __table_args__ = (
        CheckConstraint(_in("method", PaymentMethod), name="method"),
        CheckConstraint("amount > 0", name="amount_positive"),
        UniqueConstraint("sale_id", "method", name="uq_sale_payments_sale_id_method"),
        ForeignKeyConstraint(
            ["tenant_id", "sale_id"],
            ["sales.tenant_id", "sales.id"],
            name="fk_sale_payments_tenant_id_sale_id_sales",
        ),
        Index("ix_sale_payments_tenant_id_sale_id", "tenant_id", "sale_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, server_default=func.gen_random_uuid()
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    sale_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    method: Mapped[str] = mapped_column(String(20), nullable=False)
    amount: Mapped[Decimal] = _amount()
