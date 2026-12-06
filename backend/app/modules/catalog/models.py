"""Categorías y productos. RLS, permisos y FK compuestas: migración `0005_catalog`."""

import uuid
from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Literal

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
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


class StockLevel(StrEnum):
    """`sin_stock`: saldo 0; `bajo`: 0 < saldo ≤ min_stock; `en_stock`: saldo > min_stock (o
    saldo > 0 sin mínimo). Sin `min_stock`, un producto nunca está "bajo"."""

    en_stock = "en_stock"
    bajo = "bajo"
    sin_stock = "sin_stock"


# Orden de los productos (`-` = descendente). `cost` y `markup_pct` solo con `catalog.manage`.
ProductSortKey = Literal[
    "name",
    "-name",
    "sku",
    "-sku",
    "sale_price",
    "-sale_price",
    "stock_quantity",
    "-stock_quantity",
    "created_at",
    "-created_at",
    "cost",
    "-cost",
    "markup_pct",
    "-markup_pct",
]
CategorySortKey = Literal["name", "-name", "created_at", "-created_at"]

# Longitudes máximas (caracteres): columnas y esquemas usan las mismas.
CATEGORY_NAME_MAX = 100
PRODUCT_NAME_MAX = 200
SKU_MAX = 64
DESCRIPTION_MAX = 2000

# Escalas de la base: dinero NUMERIC(14,4), porcentajes NUMERIC(7,4), cantidades NUMERIC(14,3).
MONEY_DIGITS, MONEY_PLACES = 14, 4
PCT_DIGITS, PCT_PLACES = 7, 4
QTY_DIGITS, QTY_PLACES = 14, 3
PERCENTAGES = ("markup_pct", "iva_pct", "ganancias_pct", "iibb_pct", "otros_pct")

CATEGORY_NAME_INDEX = "uq_categories_tenant_id_name"
PRODUCT_SKU_INDEX = "uq_products_tenant_id_sku"


def _timestamp() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class Category(Base):
    __tablename__ = "categories"
    __table_args__ = (
        UniqueConstraint("tenant_id", "id", name="uq_categories_tenant_id_id"),
        Index(
            CATEGORY_NAME_INDEX,
            "tenant_id",
            text("lower(name)"),
            unique=True,
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, server_default=func.gen_random_uuid()
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(CATEGORY_NAME_MAX), nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _timestamp()
    updated_at: Mapped[datetime] = _timestamp()


def _pct_column() -> Mapped[Decimal]:
    return mapped_column(Numeric(PCT_DIGITS, PCT_PLACES), nullable=False, server_default=text("0"))


class Product(Base):
    __tablename__ = "products"
    __table_args__ = (
        # Destino de la FK compuesta de `stock_movements` (migración `0006_inventory`).
        UniqueConstraint("tenant_id", "id", name="uq_products_tenant_id_id"),
        CheckConstraint("status IN ('active', 'inactive')", name="status"),
        CheckConstraint("cost >= 0", name="cost_non_negative"),
        CheckConstraint("sale_price >= 0", name="sale_price_non_negative"),
        *(CheckConstraint(f"{n} BETWEEN 0 AND 1000", name=n) for n in PERCENTAGES),
        CheckConstraint("stock_quantity >= 0", name="stock_quantity_non_negative"),
        CheckConstraint("min_stock IS NULL OR min_stock >= 0", name="min_stock_non_negative"),
        CheckConstraint("max_stock IS NULL OR max_stock >= 0", name="max_stock_non_negative"),
        CheckConstraint(
            "min_stock IS NULL OR max_stock IS NULL OR max_stock >= min_stock",
            name="stock_range",
        ),
        ForeignKeyConstraint(
            ["tenant_id", "category_id"],
            ["categories.tenant_id", "categories.id"],
            name="fk_products_tenant_id_category_id_categories",
        ),
        ForeignKeyConstraint(
            ["tenant_id", "supplier_id"],
            ["suppliers.tenant_id", "suppliers.id"],
            name="fk_products_tenant_id_supplier_id_suppliers",
        ),
        Index(
            PRODUCT_SKU_INDEX,
            "tenant_id",
            text("lower(sku)"),
            unique=True,
            postgresql_where=text("deleted_at IS NULL"),
        ),
        Index("ix_products_tenant_id_name", "tenant_id", "name"),
        Index("ix_products_category_id", "category_id"),
        Index("ix_products_supplier_id", "supplier_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, server_default=func.gen_random_uuid()
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(PRODUCT_NAME_MAX), nullable=False)
    sku: Mapped[str] = mapped_column(String(SKU_MAX), nullable=False)
    description: Mapped[str | None] = mapped_column(String(DESCRIPTION_MAX))
    category_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    supplier_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    cost: Mapped[Decimal] = mapped_column(Numeric(MONEY_DIGITS, MONEY_PLACES), nullable=False)
    markup_pct: Mapped[Decimal] = _pct_column()
    iva_pct: Mapped[Decimal] = _pct_column()
    ganancias_pct: Mapped[Decimal] = _pct_column()
    iibb_pct: Mapped[Decimal] = _pct_column()
    otros_pct: Mapped[Decimal] = _pct_column()
    sale_price: Mapped[Decimal] = mapped_column(Numeric(MONEY_DIGITS, MONEY_PLACES), nullable=False)
    min_stock: Mapped[Decimal | None] = mapped_column(Numeric(QTY_DIGITS, QTY_PLACES))
    max_stock: Mapped[Decimal | None] = mapped_column(Numeric(QTY_DIGITS, QTY_PLACES))
    stock_quantity: Mapped[Decimal] = mapped_column(
        Numeric(QTY_DIGITS, QTY_PLACES), nullable=False, server_default=text("0")
    )
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default="active")
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _timestamp()
    updated_at: Mapped[datetime] = _timestamp()
