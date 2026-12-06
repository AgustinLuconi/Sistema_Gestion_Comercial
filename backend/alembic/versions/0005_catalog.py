"""Categorías y productos, con RLS, SKU y nombre de categoría únicos entre los no borrados.

Revision ID: 0005_catalog
Revises: 0004_parties
Create Date: 2026-12-06

Los privilegios por defecto de `docker/db/init/01-roles.sql` cubren a `sc_app` y `sc_admin`
(claves `uuid`, sin secuencias). Las referencias del producto a su categoría y a su proveedor
son FK compuestas con `tenant_id`: las FK no pasan por RLS, así que una FK simple dejaría apuntar
a una fila de otro comercio conociendo su id. Para eso `categories` y `suppliers` llevan una
restricción única `(tenant_id, id)`.
"""

from collections.abc import Sequence
from datetime import datetime

import sqlalchemy as sa

from alembic import op
from app.core.rls import enable_tenant_rls

revision: str = "0005_catalog"
down_revision: str | None = "0004_parties"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID_PK = sa.text("gen_random_uuid()")
NOW = sa.text("now()")
ZERO = sa.text("0")
PERCENTAGES = ("markup_pct", "iva_pct", "ganancias_pct", "iibb_pct", "otros_pct")


def _timestamp(name: str) -> sa.Column[datetime]:
    return sa.Column(name, sa.DateTime(timezone=True), server_default=NOW, nullable=False)


def upgrade() -> None:
    op.create_unique_constraint("uq_suppliers_tenant_id_id", "suppliers", ["tenant_id", "id"])

    op.create_table(
        "categories",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        _timestamp("created_at"),
        _timestamp("updated_at"),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_categories_tenant_id_tenants")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_categories")),
        sa.UniqueConstraint("tenant_id", "id", name="uq_categories_tenant_id_id"),
    )
    op.create_index(
        "uq_categories_tenant_id_name",
        "categories",
        ["tenant_id", sa.text("lower(name)")],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )

    op.create_table(
        "products",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("sku", sa.String(64), nullable=False),
        sa.Column("description", sa.String(2000)),
        sa.Column("category_id", sa.Uuid(), nullable=False),
        sa.Column("supplier_id", sa.Uuid()),
        sa.Column("cost", sa.Numeric(14, 4), nullable=False),
        *(
            sa.Column(name, sa.Numeric(7, 4), server_default=ZERO, nullable=False)
            for name in PERCENTAGES
        ),
        sa.Column("sale_price", sa.Numeric(14, 4), nullable=False),
        sa.Column("min_stock", sa.Numeric(14, 3)),
        sa.Column("max_stock", sa.Numeric(14, 3)),
        sa.Column("stock_quantity", sa.Numeric(14, 3), server_default=ZERO, nullable=False),
        sa.Column("status", sa.String(20), server_default="active", nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        _timestamp("created_at"),
        _timestamp("updated_at"),
        sa.CheckConstraint("status IN ('active', 'inactive')", name=op.f("ck_products_status")),
        sa.CheckConstraint("cost >= 0", name=op.f("ck_products_cost_non_negative")),
        sa.CheckConstraint("sale_price >= 0", name=op.f("ck_products_sale_price_non_negative")),
        *(
            sa.CheckConstraint(f"{name} BETWEEN 0 AND 1000", name=op.f(f"ck_products_{name}"))
            for name in PERCENTAGES
        ),
        sa.CheckConstraint(
            "stock_quantity >= 0", name=op.f("ck_products_stock_quantity_non_negative")
        ),
        sa.CheckConstraint(
            "min_stock IS NULL OR min_stock >= 0", name=op.f("ck_products_min_stock_non_negative")
        ),
        sa.CheckConstraint(
            "max_stock IS NULL OR max_stock >= 0", name=op.f("ck_products_max_stock_non_negative")
        ),
        sa.CheckConstraint(
            "min_stock IS NULL OR max_stock IS NULL OR max_stock >= min_stock",
            name=op.f("ck_products_stock_range"),
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_products_tenant_id_tenants")
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "category_id"],
            ["categories.tenant_id", "categories.id"],
            name="fk_products_tenant_id_category_id_categories",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "supplier_id"],
            ["suppliers.tenant_id", "suppliers.id"],
            name="fk_products_tenant_id_supplier_id_suppliers",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_products")),
    )
    op.create_index(
        "uq_products_tenant_id_sku",
        "products",
        ["tenant_id", sa.text("lower(sku)")],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_index("ix_products_tenant_id_name", "products", ["tenant_id", "name"])
    op.create_index("ix_products_category_id", "products", ["category_id"])
    op.create_index("ix_products_supplier_id", "products", ["supplier_id"])

    enable_tenant_rls("categories")
    enable_tenant_rls("products")


def downgrade() -> None:
    op.drop_table("products")
    op.drop_table("categories")
    op.drop_constraint("uq_suppliers_tenant_id_id", "suppliers", type_="unique")
