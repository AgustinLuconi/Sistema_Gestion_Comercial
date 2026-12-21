"""Entrada y salida de la API de movimientos de stock.

La cantidad se envía siempre positiva (`> 0`, NUMERIC(14,3), sin NaN ni infinitos); el tipo
decide el signo con que se guarda (`adjustment_out` resta). El motivo se recorta y un motivo
vacío es "sin motivo": en los ajustes eso da `422 reason_required` (regla del service).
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

from app.modules.inventory.models import (
    QTY_DIGITS,
    QTY_PLACES,
    REASON_MAX,
    ManualMovementKind,
    MovementKind,
)

_QUANTUM = Decimal(1).scaleb(-QTY_PLACES)


def _blank_to_none(value: Any) -> Any:
    if isinstance(value, str):
        value = value.strip()
        return value or None
    return value


PositiveQuantity = Annotated[
    Decimal,
    Field(gt=0, max_digits=QTY_DIGITS, decimal_places=QTY_PLACES, allow_inf_nan=False),
    AfterValidator(lambda value: value.quantize(_QUANTUM)),
]
# Sin el carácter NUL, que PostgreSQL no admite en `text`.
Reason = Annotated[
    Annotated[str, StringConstraints(max_length=REASON_MAX, pattern=r"^[^\x00]*$")] | None,
    BeforeValidator(_blank_to_none),
]


class StockMovementCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: ManualMovementKind
    quantity: PositiveQuantity
    reason: Reason = None


class StockMovementOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    product_id: uuid.UUID
    kind: MovementKind
    quantity: Decimal = Field(description="Con signo: negativa en las salidas.")
    balance_after: Decimal = Field(description="Saldo del producto después del movimiento.")
    reason: str | None
    reference_type: str | None
    reference_id: uuid.UUID | None
    created_by: uuid.UUID
    created_at: datetime
