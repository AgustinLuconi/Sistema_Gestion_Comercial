"""Entrada y salida de la API de proveedores y clientes.

Los textos se recortan, un texto vacío es "sin valor" (`null`), no pueden llevar el carácter NUL
(PostgreSQL no lo admite en `text`) y tienen longitud máxima. Los errores de documento (CUIT,
DNI) no se validan aquí: son reglas de negocio con código propio (ver `service`).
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
    EmailStr,
    Field,
    StringConstraints,
    model_validator,
)

from app.modules.parties.models import (
    EMAIL_MAX,
    NAME_MAX,
    CustomerCategory,
    DocType,
    IvaCondition,
    Status,
)


def _strip(value: Any) -> Any:
    return value.strip() if isinstance(value, str) else value


def _blank_to_none(value: Any) -> Any:
    value = _strip(value)
    return None if value == "" else value


def _no_nul[T](value: T) -> T:
    if isinstance(value, str) and "\x00" in value:
        raise ValueError("no puede contener el carácter NUL")
    return value


def _max_len(limit: int) -> Any:
    def check(value: str | None) -> str | None:
        if value is not None and len(value) > limit:
            raise ValueError(f"máximo {limit} caracteres")
        return value

    return AfterValidator(check)


# Textos opcionales por longitud máxima (las columnas de `models` usan las mismas constantes:
# teléfono 50, dirección y sitio web 300, categoría y ciudad 100, condiciones y contacto 200,
# código postal, documento y CUIT de entrada 20, notas 2000).
Text20 = Annotated[
    Annotated[str, AfterValidator(_no_nul), StringConstraints(max_length=20)] | None,
    BeforeValidator(_blank_to_none),
]
Text50 = Annotated[
    Annotated[str, AfterValidator(_no_nul), StringConstraints(max_length=50)] | None,
    BeforeValidator(_blank_to_none),
]
Text100 = Annotated[
    Annotated[str, AfterValidator(_no_nul), StringConstraints(max_length=100)] | None,
    BeforeValidator(_blank_to_none),
]
Text200 = Annotated[
    Annotated[str, AfterValidator(_no_nul), StringConstraints(max_length=200)] | None,
    BeforeValidator(_blank_to_none),
]
Text300 = Annotated[
    Annotated[str, AfterValidator(_no_nul), StringConstraints(max_length=300)] | None,
    BeforeValidator(_blank_to_none),
]
Text2000 = Annotated[
    Annotated[str, AfterValidator(_no_nul), StringConstraints(max_length=2000)] | None,
    BeforeValidator(_blank_to_none),
]

Name = Annotated[
    str,
    BeforeValidator(_strip),
    AfterValidator(_no_nul),
    Field(min_length=1, max_length=NAME_MAX),
]
OptEmail = Annotated[EmailStr | None, BeforeValidator(_blank_to_none), _max_len(EMAIL_MAX)]
CreditLimit = Annotated[
    Decimal,
    Field(ge=0, max_digits=14, decimal_places=2),
    AfterValidator(lambda v: v.quantize(Decimal("0.01"))),  # siempre con dos decimales
]


def _reject_nulls(model: BaseModel, names: frozenset[str]) -> None:
    """Un campo no nulable puede omitirse en un PATCH pero no enviarse como `null`."""
    for name in model.model_fields_set & names:
        if getattr(model, name) is None:
            raise ValueError(f"{name} no puede ser null")


class _Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- Proveedores -------------------------------------------------------------------------------


class SupplierCreate(BaseModel):
    model_config = ConfigDict(use_enum_values=True)

    name: Name
    contact_name: Text200 = None
    email: OptEmail = None
    phone: Text50 = None
    address: Text300 = None
    category: Text100 = None
    tax_id: Text20 = None
    payment_terms: Text200 = None
    website: Text300 = None
    notes: Text2000 = None
    status: Status = Status.active


class SupplierUpdate(SupplierCreate):
    """Edición parcial: solo se aplican los campos enviados."""

    name: Name | None = None  # type: ignore[assignment]
    status: Status | None = None  # type: ignore[assignment]

    @model_validator(mode="after")
    def _reject_null(self) -> "SupplierUpdate":
        _reject_nulls(self, frozenset({"name", "status"}))
        return self


class SupplierOut(_Out):
    id: uuid.UUID
    name: str
    contact_name: str | None
    email: str | None
    phone: str | None
    address: str | None
    category: str | None
    tax_id: str | None
    payment_terms: str | None
    website: str | None
    notes: str | None
    status: Status
    created_at: datetime
    updated_at: datetime


# --- Clientes ----------------------------------------------------------------------------------


class CustomerCreate(BaseModel):
    model_config = ConfigDict(use_enum_values=True)

    name: Name
    email: OptEmail = None
    phone: Text50 = None
    address: Text300 = None
    city: Text100 = None
    postal_code: Text20 = None
    doc_type: DocType | None = None
    doc_number: Text20 = None
    iva_condition: IvaCondition = IvaCondition.consumidor_final
    category: CustomerCategory = CustomerCategory.nuevo
    credit_limit: CreditLimit = Decimal("0.00")
    payment_terms: Text200 = None
    notes: Text2000 = None
    status: Status = Status.active


class CustomerUpdate(CustomerCreate):
    """Edición parcial: solo se aplican los campos enviados."""

    name: Name | None = None  # type: ignore[assignment]
    iva_condition: IvaCondition | None = None  # type: ignore[assignment]
    category: CustomerCategory | None = None  # type: ignore[assignment]
    credit_limit: CreditLimit | None = None  # type: ignore[assignment]
    status: Status | None = None  # type: ignore[assignment]

    @model_validator(mode="after")
    def _reject_null(self) -> "CustomerUpdate":
        _reject_nulls(
            self, frozenset({"name", "iva_condition", "category", "credit_limit", "status"})
        )
        return self


class CustomerOut(_Out):
    id: uuid.UUID
    name: str
    email: str | None
    phone: str | None
    address: str | None
    city: str | None
    postal_code: str | None
    doc_type: DocType | None
    doc_number: str | None
    iva_condition: IvaCondition
    category: CustomerCategory
    credit_limit: Decimal
    payment_terms: str | None
    notes: str | None
    status: Status
    created_at: datetime
    updated_at: datetime
