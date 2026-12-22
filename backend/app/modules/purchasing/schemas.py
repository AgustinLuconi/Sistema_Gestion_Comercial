"""Entrada y salida de la API de compras.

Cantidades positivas con hasta 3 decimales; costos con hasta 4 (en la moneda de la orden); tipo
de cambio positivo con hasta 4 decimales. Sin NaN ni infinitos.
"""

import uuid
from datetime import date, datetime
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

from app.modules.purchasing.models import (
    COST_DIGITS,
    COST_PLACES,
    NOTE_MAX,
    QTY_DIGITS,
    QTY_PLACES,
    RATE_DIGITS,
    RATE_PLACES,
    REASON_MAX,
    Currency,
    OrderStatus,
)

MAX_ITEMS = 200
_QTY = Decimal(1).scaleb(-QTY_PLACES)
_COST = Decimal(1).scaleb(-COST_PLACES)
_RATE = Decimal(1).scaleb(-RATE_PLACES)


def _blank_to_none(value: Any) -> Any:
    if isinstance(value, str):
        value = value.strip()
        return value or None
    return value


def _quantity(value: Decimal) -> Decimal:
    return value.quantize(_QTY)


def _cost(value: Decimal) -> Decimal:
    return value.quantize(_COST)


def _rate(value: Decimal) -> Decimal:
    return value.quantize(_RATE)


Quantity = Annotated[
    Decimal,
    Field(gt=0, max_digits=QTY_DIGITS, decimal_places=QTY_PLACES, allow_inf_nan=False),
    AfterValidator(_quantity),
]
Cost = Annotated[
    Decimal,
    Field(ge=0, max_digits=COST_DIGITS, decimal_places=COST_PLACES, allow_inf_nan=False),
    AfterValidator(_cost),
]
Rate = Annotated[
    Decimal,
    Field(gt=0, max_digits=RATE_DIGITS, decimal_places=RATE_PLACES, allow_inf_nan=False),
    AfterValidator(_rate),
]
Notes = Annotated[
    Annotated[str, StringConstraints(max_length=NOTE_MAX, pattern=r"^[^\x00]*$")] | None,
    BeforeValidator(_blank_to_none),
]
Reason = Annotated[
    str,
    BeforeValidator(lambda v: v.strip() if isinstance(v, str) else v),
    StringConstraints(min_length=1, max_length=REASON_MAX, pattern=r"^[^\x00]*$"),
]


class OrderItemIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_id: uuid.UUID
    quantity: Quantity
    unit_cost: Cost = Field(description="Costo unitario en la moneda de la orden.")


class OrderCreate(BaseModel):
    """Orden en borrador. Con `USD` el tipo de cambio es obligatorio; con `ARS` es 1."""

    model_config = ConfigDict(extra="forbid")

    supplier_id: uuid.UUID
    currency: Currency = Currency.ARS
    exchange_rate: Rate | None = None
    expected_date: date | None = None
    notes: Notes = None
    items: list[OrderItemIn] = Field(min_length=1, max_length=MAX_ITEMS)


class OrderUpdate(BaseModel):
    """Cambios a un borrador. `items` reemplaza la lista completa."""

    model_config = ConfigDict(extra="forbid")

    supplier_id: uuid.UUID | None = None
    currency: Currency | None = None
    exchange_rate: Rate | None = None
    expected_date: date | None = None
    notes: Notes = None
    items: list[OrderItemIn] | None = Field(default=None, min_length=1, max_length=MAX_ITEMS)


class OrderCancel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: Reason


class ReceiptLineIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    item_id: uuid.UUID = Field(description="Ítem de la orden que se recibe.")
    quantity: Quantity
    update_cost: bool = Field(
        default=False,
        description="Si es verdadero, el costo del producto pasa a ser el de este ítem en pesos "
        "(costo × tipo de cambio) y se recalcula su precio de venta.",
    )


class ReceiptCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lines: list[ReceiptLineIn] = Field(min_length=1, max_length=MAX_ITEMS)
    notes: Notes = None


class OrderItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    position: int
    product_id: uuid.UUID
    product_name: str
    product_sku: str
    quantity: Decimal
    unit_cost: Decimal
    line_total: Decimal = Field(description="Cantidad × costo, en la moneda de la orden.")
    received_quantity: Decimal
    pending_quantity: Decimal


class ReceiptItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    order_item_id: uuid.UUID
    product_id: uuid.UUID
    quantity: Decimal
    cost_updated: bool


class ReceiptOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    received_by: uuid.UUID
    received_at: datetime
    notes: str | None
    items: list[ReceiptItemOut]


class OrderSummary(BaseModel):
    id: uuid.UUID
    number: int
    supplier_id: uuid.UUID
    supplier_name: str
    status: OrderStatus
    currency: Currency
    exchange_rate: Decimal
    expected_date: date | None
    total: Decimal = Field(description="Total en la moneda de la orden.")
    total_ars: Decimal = Field(description="Total en pesos (total × tipo de cambio).")
    created_at: datetime
    sent_at: datetime | None
    cancelled_at: datetime | None


class OrderOut(OrderSummary):
    notes: str | None
    cancel_reason: str | None
    created_by: uuid.UUID
    updated_at: datetime
    items: list[OrderItemOut]
    receipts: list[ReceiptOut]
