"""Entrada y salida de la API de caja y ventas.

Importes en pesos con hasta 2 decimales (sin NaN ni infinitos); cantidades con hasta 3, siempre
positivas. El precio de cada ítem no se envía: sale del producto (el cajero no lo cambia).
"""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
)

from app.modules.sales.models import (
    AMOUNT_DIGITS,
    AMOUNT_PLACES,
    NOTE_MAX,
    QTY_DIGITS,
    QTY_PLACES,
    CashMovementKind,
    CashSessionStatus,
    PaymentMethod,
    SaleStatus,
)

MAX_ITEMS = 200
_CENTS = Decimal(1).scaleb(-AMOUNT_PLACES)
_QTY = Decimal(1).scaleb(-QTY_PLACES)


def _blank_to_none(value: Any) -> Any:
    if isinstance(value, str):
        value = value.strip()
        return value or None
    return value


def _to_cents(value: Decimal) -> Decimal:
    return value.quantize(_CENTS)


Amount = Annotated[
    Decimal,
    Field(ge=0, max_digits=AMOUNT_DIGITS, decimal_places=AMOUNT_PLACES, allow_inf_nan=False),
    AfterValidator(_to_cents),
]
PositiveAmount = Annotated[
    Decimal,
    Field(gt=0, max_digits=AMOUNT_DIGITS, decimal_places=AMOUNT_PLACES, allow_inf_nan=False),
    AfterValidator(_to_cents),
]
Quantity = Annotated[
    Decimal,
    Field(gt=0, max_digits=QTY_DIGITS, decimal_places=QTY_PLACES, allow_inf_nan=False),
    AfterValidator(lambda value: value.quantize(_QTY)),
]
# Texto libre sin el carácter NUL, que PostgreSQL no admite.
Note = Annotated[
    Annotated[str, StringConstraints(max_length=NOTE_MAX, pattern=r"^[^\x00]*$")] | None,
    BeforeValidator(_blank_to_none),
]
RequiredNote = Annotated[
    str,
    BeforeValidator(lambda v: v.strip() if isinstance(v, str) else v),
    StringConstraints(min_length=1, max_length=NOTE_MAX, pattern=r"^[^\x00]*$"),
]


# --- Caja -------------------------------------------------------------------------------------


class CashSessionOpen(BaseModel):
    model_config = ConfigDict(extra="forbid")

    opening_amount: Amount = Field(description="Efectivo con que se abre la caja.")


class CashSessionClose(BaseModel):
    model_config = ConfigDict(extra="forbid")

    counted_amount: Amount = Field(description="Efectivo contado al cerrar.")
    notes: Note = None


class CashMovementCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: CashMovementKind
    amount: PositiveAmount
    reason: RequiredNote


class CashMovementOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    session_id: uuid.UUID
    kind: CashMovementKind
    amount: Decimal
    reason: str
    created_by: uuid.UUID
    created_at: datetime


class PaymentTotal(BaseModel):
    method: PaymentMethod
    amount: Decimal


class CashSessionOut(BaseModel):
    """Una caja con su resumen. `expected_cash` es el efectivo que debería haber ahora (o al
    cerrar): apertura + cobros en efectivo de ventas no anuladas + ingresos − retiros."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    status: CashSessionStatus
    opening_amount: Decimal
    opened_at: datetime
    closed_at: datetime | None
    counted_amount: Decimal | None
    expected_amount: Decimal | None = Field(description="Efectivo esperado, fijado al cerrar.")
    difference: Decimal | None = Field(description="Contado − esperado (al cerrar).")
    closing_notes: str | None
    expected_cash: Decimal
    sales_count: int
    sales_total: Decimal = Field(description="Total de ventas no anuladas.")
    voided_count: int
    payments: list[PaymentTotal] = Field(description="Cobros por medio de pago.")
    cash_in: Decimal
    cash_out: Decimal


# --- Ventas -----------------------------------------------------------------------------------


class SaleItemIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_id: uuid.UUID
    quantity: Quantity


class SalePaymentIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    method: PaymentMethod
    amount: PositiveAmount


class SaleCreate(BaseModel):
    """Venta en la caja abierta de quien la registra. Los pagos deben sumar el total exacto."""

    model_config = ConfigDict(extra="forbid")

    items: list[SaleItemIn] = Field(min_length=1, max_length=MAX_ITEMS)
    payments: list[SalePaymentIn] = Field(min_length=1, max_length=len(PaymentMethod))
    customer_id: uuid.UUID | None = None


class SaleVoid(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: RequiredNote


class SaleItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    position: int
    product_id: uuid.UUID
    product_name: str
    product_sku: str
    quantity: Decimal
    unit_price: Decimal
    line_total: Decimal


class SalePaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    method: PaymentMethod
    amount: Decimal


class SaleSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    number: int
    cash_session_id: uuid.UUID
    customer_id: uuid.UUID | None
    status: SaleStatus
    total: Decimal
    created_by: uuid.UUID
    created_at: datetime
    voided_at: datetime | None


class SaleOut(SaleSummary):
    """Venta completa: lo necesario para el ticket interno (no fiscal)."""

    voided_by: uuid.UUID | None
    void_reason: str | None
    items: list[SaleItemOut]
    payments: list[SalePaymentOut]
