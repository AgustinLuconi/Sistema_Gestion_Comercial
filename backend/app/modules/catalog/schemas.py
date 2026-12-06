"""Entrada y salida de la API de categorías y productos.

Dinero, porcentajes y cantidades son `Decimal` con la misma escala que la base (costo
NUMERIC(14,4), porcentajes NUMERIC(7,4), cantidades NUMERIC(14,3)): sin NaN ni infinitos, sin
negativos y sin más dígitos de los que la columna guarda. Así nada fuera del dominio llega a
`compute_sale_price` ni a PostgreSQL (422 en vez de 500). `-0` se guarda como `0`.

Las entradas rechazan campos desconocidos (`extra="forbid"`): `stock_quantity` y `sale_price`
no se escriben por la API (el saldo cambia solo por movimientos; el precio lo calcula el
backend). El alta acepta `initial_stock`, que el router registra como movimiento `initial`.

Salida de productos: `ProductFull` para quien tiene `catalog.manage`; `ProductRestricted` (sin
costo, markup, porcentajes, stock mínimo/máximo ni proveedor) para quien solo tiene
`catalog.read`. `product_view` arma uno u otro: el restringido se construye solo con sus campos,
así que no puede llevar los ocultos aunque reciba el producto completo.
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
    model_validator,
)

from app.modules.catalog.models import (
    CATEGORY_NAME_MAX,
    DESCRIPTION_MAX,
    MONEY_DIGITS,
    MONEY_PLACES,
    PCT_DIGITS,
    PCT_PLACES,
    PRODUCT_NAME_MAX,
    QTY_DIGITS,
    QTY_PLACES,
    SKU_MAX,
    Product,
    Status,
)

# --- Tipos de entrada --------------------------------------------------------------------------


def _strip(value: Any) -> Any:
    return value.strip() if isinstance(value, str) else value


def _blank_to_none(value: Any) -> Any:
    value = _strip(value)
    return None if value == "" else value


def _no_nul[T](value: T) -> T:
    if isinstance(value, str) and "\x00" in value:
        raise ValueError("no puede contener el carácter NUL")
    return value


def _fixed(places: int) -> AfterValidator:
    """Escala fija de la columna y sin signo en el cero (`-0` → `0`)."""
    quantum = Decimal(1).scaleb(-places)

    def normalize(value: Decimal) -> Decimal:
        return (value.copy_abs() if value.is_zero() else value).quantize(quantum)

    return AfterValidator(normalize)


Money = Annotated[
    Decimal,
    Field(ge=0, max_digits=MONEY_DIGITS, decimal_places=MONEY_PLACES, allow_inf_nan=False),
    _fixed(MONEY_PLACES),
]
# NUMERIC(7,4): el máximo representable es 999.9999 (el límite de negocio es 1000).
Percentage = Annotated[
    Decimal,
    Field(
        ge=0,
        le=Decimal("999.9999"),
        max_digits=PCT_DIGITS,
        decimal_places=PCT_PLACES,
        allow_inf_nan=False,
    ),
    _fixed(PCT_PLACES),
]
Quantity = Annotated[
    Decimal,
    Field(ge=0, max_digits=QTY_DIGITS, decimal_places=QTY_PLACES, allow_inf_nan=False),
    _fixed(QTY_PLACES),
]

CategoryName = Annotated[
    str,
    BeforeValidator(_strip),
    AfterValidator(_no_nul),
    Field(min_length=1, max_length=CATEGORY_NAME_MAX),
]
ProductName = Annotated[
    str,
    BeforeValidator(_strip),
    AfterValidator(_no_nul),
    Field(min_length=1, max_length=PRODUCT_NAME_MAX),
]
Sku = Annotated[
    str, BeforeValidator(_strip), AfterValidator(_no_nul), Field(min_length=1, max_length=SKU_MAX)
]
Description = Annotated[
    Annotated[str, AfterValidator(_no_nul), StringConstraints(max_length=DESCRIPTION_MAX)] | None,
    BeforeValidator(_blank_to_none),
]

_ZERO_PCT = Decimal("0.0000")


def _reject_nulls(model: BaseModel, names: frozenset[str]) -> None:
    """Un campo no nulable puede omitirse en un PATCH pero no enviarse como `null`."""
    for name in model.model_fields_set & names:
        if getattr(model, name) is None:
            raise ValueError(f"{name} no puede ser null")


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid", use_enum_values=True)


class _Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- Categorías --------------------------------------------------------------------------------


class CategoryCreate(_In):
    name: CategoryName


class CategoryUpdate(_In):
    name: CategoryName | None = None

    @model_validator(mode="after")
    def _reject_null(self) -> "CategoryUpdate":
        _reject_nulls(self, frozenset({"name"}))
        return self


class CategoryOut(_Out):
    id: uuid.UUID
    name: str
    created_at: datetime
    updated_at: datetime


# --- Productos ---------------------------------------------------------------------------------


class ProductCreate(_In):
    name: ProductName
    sku: Sku
    description: Description = None
    category_id: uuid.UUID
    supplier_id: uuid.UUID | None = None
    cost: Money
    markup_pct: Percentage = _ZERO_PCT
    iva_pct: Percentage = _ZERO_PCT
    ganancias_pct: Percentage = _ZERO_PCT
    iibb_pct: Percentage = _ZERO_PCT
    otros_pct: Percentage = _ZERO_PCT
    min_stock: Quantity | None = None
    max_stock: Quantity | None = None
    status: Status = Status.active
    initial_stock: Annotated[
        Quantity,
        Field(
            description="Stock inicial. Si es mayor que cero, se registra un movimiento "
            "`initial` en la misma transacción que el alta."
        ),
    ] = Decimal("0.000")


_NOT_NULL = frozenset(
    {
        "name",
        "sku",
        "category_id",
        "cost",
        "markup_pct",
        "iva_pct",
        "ganancias_pct",
        "iibb_pct",
        "otros_pct",
        "status",
    }
)


class ProductUpdate(_In):
    """Edición parcial: solo se aplican los campos enviados. Sin saldo ni precio."""

    name: ProductName | None = None
    sku: Sku | None = None
    description: Description = None
    category_id: uuid.UUID | None = None
    supplier_id: uuid.UUID | None = None
    cost: Money | None = None
    markup_pct: Percentage | None = None
    iva_pct: Percentage | None = None
    ganancias_pct: Percentage | None = None
    iibb_pct: Percentage | None = None
    otros_pct: Percentage | None = None
    min_stock: Quantity | None = None
    max_stock: Quantity | None = None
    status: Status | None = None

    @model_validator(mode="after")
    def _reject_null(self) -> "ProductUpdate":
        _reject_nulls(self, _NOT_NULL)
        return self


class ProductRestricted(_Out):
    """Vista de quien solo tiene `catalog.read` (el cajero)."""

    id: uuid.UUID
    name: str
    sku: str
    category_id: uuid.UUID
    description: str | None
    sale_price: Decimal
    stock_quantity: Decimal
    status: Status


class ProductFull(_Out):
    """Vista completa, para quien tiene `catalog.manage`."""

    id: uuid.UUID
    name: str
    sku: str
    description: str | None
    category_id: uuid.UUID
    supplier_id: uuid.UUID | None
    cost: Decimal
    markup_pct: Decimal
    iva_pct: Decimal
    ganancias_pct: Decimal
    iibb_pct: Decimal
    otros_pct: Decimal
    sale_price: Decimal
    min_stock: Decimal | None
    max_stock: Decimal | None
    stock_quantity: Decimal
    status: Status
    created_at: datetime
    updated_at: datetime


def restricted_product(product: Product) -> ProductRestricted:
    """Vista restringida: se copian solo sus propios campos, nunca el resto del producto."""
    return ProductRestricted.model_validate(
        {name: getattr(product, name) for name in ProductRestricted.model_fields}
    )


def product_view(product: Product, *, full: bool) -> ProductFull | ProductRestricted:
    """Esquema de salida según el permiso (`full`: tiene `catalog.manage`)."""
    if full:
        return ProductFull.model_validate(product)
    return restricted_product(product)
