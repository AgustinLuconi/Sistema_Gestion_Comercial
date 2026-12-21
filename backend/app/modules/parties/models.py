"""Proveedores y clientes. RLS y permisos de las tablas: migración `0004_parties`."""

import uuid
from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Literal

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    String,
    UniqueConstraint,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class Status(StrEnum):
    active = "active"
    inactive = "inactive"


class IvaCondition(StrEnum):
    responsable_inscripto = "responsable_inscripto"
    monotributo = "monotributo"
    exento = "exento"
    consumidor_final = "consumidor_final"


class DocType(StrEnum):
    cuit = "cuit"
    cuil = "cuil"
    dni = "dni"


class CustomerCategory(StrEnum):
    vip = "VIP"
    premium = "Premium"
    regular = "Regular"
    nuevo = "Nuevo"


# Orden permitido de los listados (`-` = descendente). El resto de la cadena es el nombre de la
# columna: no se aceptan otros valores.
SortKey = Literal["name", "-name", "created_at", "-created_at"]

# Longitudes máximas (caracteres): las usan las columnas y los esquemas de la API.
NAME_MAX = 200
EMAIL_MAX = 254
PHONE_MAX = 50
ADDRESS_MAX = 300
CATEGORY_MAX = 100
CITY_MAX = 100
POSTAL_CODE_MAX = 20
DOC_NUMBER_MAX = 20
PAYMENT_TERMS_MAX = 200
WEBSITE_MAX = 300
NOTES_MAX = 2000


def _in(column: str, values: type[StrEnum]) -> str:
    return f"{column} IN ({', '.join(repr(v.value) for v in values)})"


class Supplier(Base):
    __tablename__ = "suppliers"
    __table_args__ = (
        CheckConstraint(_in("status", Status), name="status"),
        # Destino de la FK compuesta de `products` (migración 0005_catalog).
        UniqueConstraint("tenant_id", "id", name="uq_suppliers_tenant_id_id"),
        Index(
            "uq_suppliers_tenant_id_tax_id",
            "tenant_id",
            "tax_id",
            unique=True,
            postgresql_where=text("deleted_at IS NULL AND tax_id IS NOT NULL"),
        ),
        Index("ix_suppliers_tenant_id_name", "tenant_id", "name"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, server_default=func.gen_random_uuid()
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(NAME_MAX), nullable=False)
    contact_name: Mapped[str | None] = mapped_column(String(NAME_MAX))
    email: Mapped[str | None] = mapped_column(String(EMAIL_MAX))
    phone: Mapped[str | None] = mapped_column(String(PHONE_MAX))
    address: Mapped[str | None] = mapped_column(String(ADDRESS_MAX))
    category: Mapped[str | None] = mapped_column(String(CATEGORY_MAX))
    tax_id: Mapped[str | None] = mapped_column(String(11))
    payment_terms: Mapped[str | None] = mapped_column(String(PAYMENT_TERMS_MAX))
    website: Mapped[str | None] = mapped_column(String(WEBSITE_MAX))
    notes: Mapped[str | None] = mapped_column(String(NOTES_MAX))
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default="active")
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class Customer(Base):
    __tablename__ = "customers"
    __table_args__ = (
        CheckConstraint(_in("status", Status), name="status"),
        CheckConstraint(_in("iva_condition", IvaCondition), name="iva_condition"),
        CheckConstraint(_in("category", CustomerCategory), name="category"),
        CheckConstraint("doc_type IS NULL OR " + _in("doc_type", DocType), name="doc_type"),
        CheckConstraint("(doc_type IS NULL) = (doc_number IS NULL)", name="document_complete"),
        CheckConstraint("credit_limit >= 0", name="credit_limit_non_negative"),
        # Destino de FK compuestas (ventas): migración `0008_sales`.
        UniqueConstraint("tenant_id", "id", name="uq_customers_tenant_id_id"),
        Index(
            "uq_customers_tenant_id_doc_type_doc_number",
            "tenant_id",
            "doc_type",
            "doc_number",
            unique=True,
            postgresql_where=text(
                "deleted_at IS NULL AND doc_type IS NOT NULL AND doc_number IS NOT NULL"
            ),
        ),
        Index("ix_customers_tenant_id_name", "tenant_id", "name"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, server_default=func.gen_random_uuid()
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(NAME_MAX), nullable=False)
    email: Mapped[str | None] = mapped_column(String(EMAIL_MAX))
    phone: Mapped[str | None] = mapped_column(String(PHONE_MAX))
    address: Mapped[str | None] = mapped_column(String(ADDRESS_MAX))
    city: Mapped[str | None] = mapped_column(String(CITY_MAX))
    postal_code: Mapped[str | None] = mapped_column(String(POSTAL_CODE_MAX))
    doc_type: Mapped[str | None] = mapped_column(String(10))
    doc_number: Mapped[str | None] = mapped_column(String(DOC_NUMBER_MAX))
    iva_condition: Mapped[str] = mapped_column(
        String(30), nullable=False, server_default="consumidor_final"
    )
    category: Mapped[str] = mapped_column(String(20), nullable=False, server_default="Nuevo")
    credit_limit: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, server_default=text("0")
    )
    payment_terms: Mapped[str | None] = mapped_column(String(PAYMENT_TERMS_MAX))
    notes: Mapped[str | None] = mapped_column(String(NOTES_MAX))
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default="active")
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
