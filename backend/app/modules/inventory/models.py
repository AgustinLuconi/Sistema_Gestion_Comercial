"""Libro de movimientos de stock. RLS, permisos y restricciones: migración `0006_inventory`.

Cada fila es un movimiento con signo (`quantity` > 0 entra, < 0 sale) y el saldo que dejó en el
producto (`balance_after`). La aplicación solo agrega filas: `sc_app` no tiene UPDATE ni
DELETE sobre la tabla. `created_at` es `clock_timestamp()` (no `now()`): se toma al insertar,
con el producto ya bloqueado, así que el orden por fecha de los movimientos de un producto es el
orden en que se aplicaron (con `now()` sería el del comienzo de cada transacción).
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
    Numeric,
    String,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base

# Misma escala que `products.stock_quantity`: NUMERIC(14,3).
QTY_DIGITS, QTY_PLACES = 14, 3
REASON_MAX = 500
INITIAL_STOCK_INDEX = "uq_stock_movements_tenant_id_product_id_initial"


class MovementKind(StrEnum):
    """Tipos de movimiento."""

    initial = "initial"
    adjustment_in = "adjustment_in"
    adjustment_out = "adjustment_out"
    # Generados por una venta y por su anulación; llevan la venta como referencia.
    sale = "sale"
    sale_void = "sale_void"
    # Generado por la recepción de una orden de compra; lleva la recepción como referencia.
    purchase_receipt = "purchase_receipt"


class ManualMovementKind(StrEnum):
    """Tipos que se registran a mano desde la API de stock (el resto los genera otro módulo)."""

    initial = "initial"
    adjustment_in = "adjustment_in"
    adjustment_out = "adjustment_out"


# Tipos que restan del saldo (se guardan con cantidad negativa), tipos que exigen motivo y tipos
# que exigen referencia (el documento que los originó).
OUTBOUND = frozenset({MovementKind.adjustment_out, MovementKind.sale})
ADJUSTMENTS = frozenset({MovementKind.adjustment_in, MovementKind.adjustment_out})
REFERENCED = frozenset({MovementKind.sale, MovementKind.sale_void, MovementKind.purchase_receipt})


def _sql_list(kinds: frozenset[MovementKind]) -> str:
    return ", ".join(f"'{k.value}'" for k in sorted(kinds))


_ALL = frozenset(MovementKind)
_INBOUND = _ALL - OUTBOUND

KIND_CHECK = f"kind IN ({_sql_list(_ALL)})"
QUANTITY_SIGN_CHECK = (
    f"(kind IN ({_sql_list(_INBOUND)}) AND quantity > 0) "
    f"OR (kind IN ({_sql_list(OUTBOUND)}) AND quantity < 0)"
)
REASON_CHECK = f"kind NOT IN ({_sql_list(ADJUSTMENTS)}) OR btrim(coalesce(reason, '')) <> ''"
REFERENCE_CHECK = f"kind NOT IN ({_sql_list(REFERENCED)}) OR reference_id IS NOT NULL"


class StockMovement(Base):
    __tablename__ = "stock_movements"
    __table_args__ = (
        CheckConstraint(KIND_CHECK, name="kind"),
        CheckConstraint("quantity <> 0", name="quantity_non_zero"),
        CheckConstraint(QUANTITY_SIGN_CHECK, name="quantity_sign"),
        CheckConstraint("balance_after >= 0", name="balance_after_non_negative"),
        CheckConstraint(REASON_CHECK, name="adjustment_reason"),
        CheckConstraint("(reference_type IS NULL) = (reference_id IS NULL)", name="reference_pair"),
        CheckConstraint(REFERENCE_CHECK, name="reference_required"),
        ForeignKeyConstraint(
            ["tenant_id", "product_id"],
            ["products.tenant_id", "products.id"],
            name="fk_stock_movements_tenant_id_product_id_products",
        ),
        Index(
            "ix_stock_movements_tenant_id_product_id_created_at",
            "tenant_id",
            "product_id",
            "created_at",
        ),
        # Un solo stock inicial por producto (migración `0007_unique_initial_stock`).
        Index(
            INITIAL_STOCK_INDEX,
            "tenant_id",
            "product_id",
            unique=True,
            postgresql_where=text("kind = 'initial'"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, server_default=func.gen_random_uuid()
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    product_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    kind: Mapped[str] = mapped_column(String(30), nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Numeric(QTY_DIGITS, QTY_PLACES), nullable=False)
    balance_after: Mapped[Decimal] = mapped_column(Numeric(QTY_DIGITS, QTY_PLACES), nullable=False)
    reason: Mapped[str | None] = mapped_column(String(REASON_MAX))
    # Origen del movimiento (compra, venta...); nulos para los ajustes y el inicial.
    reference_type: Mapped[str | None] = mapped_column(String(30))
    reference_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.clock_timestamp()
    )
