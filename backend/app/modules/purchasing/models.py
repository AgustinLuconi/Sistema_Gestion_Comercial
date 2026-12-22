"""Órdenes de compra, sus ítems y las recepciones. RLS, permisos y FK compuestas: migración
`0009_purchasing`.

- Estados: `draft` (se edita) → `sent` → `partially_received` → `received`; `cancelled` desde
  borrador, enviada o parcialmente recibida (lo ya recibido queda).
- Moneda: pesos o dólares, con el tipo de cambio cargado a mano (1 para pesos). El costo de cada
  ítem está en la moneda de la orden; los totales en pesos usan ese tipo de cambio.
- Cada recepción suma stock con un movimiento `purchase_receipt` por producto.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import (
    CheckConstraint,
    Date,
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
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base

COST_DIGITS, COST_PLACES = 14, 4
RATE_DIGITS, RATE_PLACES = 14, 4
QTY_DIGITS, QTY_PLACES = 14, 3
NOTE_MAX = 2000
REASON_MAX = 500
ORDER_NUMBER_CONSTRAINT = "uq_purchase_orders_tenant_id_number"


class OrderStatus(StrEnum):
    draft = "draft"
    sent = "sent"
    partially_received = "partially_received"
    received = "received"
    cancelled = "cancelled"


class Currency(StrEnum):
    ARS = "ARS"
    USD = "USD"


def _in(column: str, values: type[StrEnum]) -> str:
    return f"{column} IN ({', '.join(repr(v.value) for v in values)})"


def _now() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"
    __table_args__ = (
        CheckConstraint(_in("status", OrderStatus), name="status"),
        CheckConstraint(_in("currency", Currency), name="currency"),
        CheckConstraint("number > 0", name="number_positive"),
        CheckConstraint("exchange_rate > 0", name="exchange_rate_positive"),
        CheckConstraint("currency <> 'ARS' OR exchange_rate = 1", name="ars_rate_one"),
        CheckConstraint(
            "(status = 'cancelled' AND cancelled_at IS NOT NULL "
            "AND btrim(coalesce(cancel_reason, '')) <> '') OR "
            "(status <> 'cancelled' AND cancelled_at IS NULL AND cancel_reason IS NULL)",
            name="cancel_consistency",
        ),
        CheckConstraint(
            "status IN ('draft', 'cancelled') OR sent_at IS NOT NULL", name="sent_consistency"
        ),
        UniqueConstraint("tenant_id", "id", name="uq_purchase_orders_tenant_id_id"),
        UniqueConstraint("tenant_id", "number", name=ORDER_NUMBER_CONSTRAINT),
        ForeignKeyConstraint(
            ["tenant_id", "supplier_id"],
            ["suppliers.tenant_id", "suppliers.id"],
            name="fk_purchase_orders_tenant_id_supplier_id_suppliers",
        ),
        Index("ix_purchase_orders_tenant_id_created_at", "tenant_id", "created_at"),
        Index("ix_purchase_orders_tenant_id_supplier_id", "tenant_id", "supplier_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, server_default=func.gen_random_uuid()
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    supplier_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False, server_default="draft")
    currency: Mapped[str] = mapped_column(String(3), nullable=False, server_default="ARS")
    exchange_rate: Mapped[Decimal] = mapped_column(
        Numeric(RATE_DIGITS, RATE_PLACES), nullable=False, server_default="1"
    )
    expected_date: Mapped[date | None] = mapped_column(Date)
    notes: Mapped[str | None] = mapped_column(String(NOTE_MAX))
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = _now()
    updated_at: Mapped[datetime] = _now()
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_reason: Mapped[str | None] = mapped_column(String(REASON_MAX))


class PurchaseOrderItem(Base):
    __tablename__ = "purchase_order_items"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="quantity_positive"),
        CheckConstraint("unit_cost >= 0", name="unit_cost_non_negative"),
        CheckConstraint("position >= 0", name="position_non_negative"),
        CheckConstraint(
            "received_quantity >= 0 AND received_quantity <= quantity",
            name="received_within_quantity",
        ),
        UniqueConstraint("tenant_id", "id", name="uq_purchase_order_items_tenant_id_id"),
        UniqueConstraint("order_id", "product_id", name="uq_purchase_order_items_order_product"),
        UniqueConstraint("order_id", "position", name="uq_purchase_order_items_order_position"),
        ForeignKeyConstraint(
            ["tenant_id", "order_id"],
            ["purchase_orders.tenant_id", "purchase_orders.id"],
            name="fk_purchase_order_items_tenant_id_order_id_purchase_orders",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["tenant_id", "product_id"],
            ["products.tenant_id", "products.id"],
            name="fk_purchase_order_items_tenant_id_product_id_products",
        ),
        Index("ix_purchase_order_items_tenant_id_order_id", "tenant_id", "order_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, server_default=func.gen_random_uuid()
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    order_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    product_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Numeric(QTY_DIGITS, QTY_PLACES), nullable=False)
    unit_cost: Mapped[Decimal] = mapped_column(Numeric(COST_DIGITS, COST_PLACES), nullable=False)
    received_quantity: Mapped[Decimal] = mapped_column(
        Numeric(QTY_DIGITS, QTY_PLACES), nullable=False, server_default="0"
    )


class PurchaseReceipt(Base):
    __tablename__ = "purchase_receipts"
    __table_args__ = (
        UniqueConstraint("tenant_id", "id", name="uq_purchase_receipts_tenant_id_id"),
        ForeignKeyConstraint(
            ["tenant_id", "order_id"],
            ["purchase_orders.tenant_id", "purchase_orders.id"],
            name="fk_purchase_receipts_tenant_id_order_id_purchase_orders",
        ),
        Index("ix_purchase_receipts_tenant_id_order_id", "tenant_id", "order_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, server_default=func.gen_random_uuid()
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    order_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    notes: Mapped[str | None] = mapped_column(String(NOTE_MAX))
    received_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.clock_timestamp()
    )


class PurchaseReceiptItem(Base):
    __tablename__ = "purchase_receipt_items"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="quantity_positive"),
        UniqueConstraint("receipt_id", "order_item_id", name="uq_purchase_receipt_items_line"),
        ForeignKeyConstraint(
            ["tenant_id", "receipt_id"],
            ["purchase_receipts.tenant_id", "purchase_receipts.id"],
            name="fk_purchase_receipt_items_tenant_id_receipt_id_receipts",
        ),
        ForeignKeyConstraint(
            ["tenant_id", "order_item_id"],
            ["purchase_order_items.tenant_id", "purchase_order_items.id"],
            name="fk_purchase_receipt_items_tenant_id_order_item_id_items",
        ),
        Index("ix_purchase_receipt_items_tenant_id_receipt_id", "tenant_id", "receipt_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, server_default=func.gen_random_uuid()
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    receipt_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    order_item_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    product_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Numeric(QTY_DIGITS, QTY_PLACES), nullable=False)
    # Si esta recepción actualizó el costo del producto (en pesos: costo × tipo de cambio).
    cost_updated: Mapped[bool] = mapped_column(nullable=False, server_default="false")
