"""Libro de movimientos de stock, con RLS y de solo agregado para la aplicación.

Revision ID: 0006_inventory
Revises: 0005_catalog
Create Date: 2026-12-06

Los privilegios por defecto de `docker/db/init/01-roles.sql` dan a `sc_app` SELECT, INSERT,
UPDATE y DELETE sobre toda tabla nueva: aquí se le quitan UPDATE y DELETE (y TRUNCATE, que no
tiene, por las dudas) para que el libro no se pueda reescribir. `sc_admin` conserva todos los
privilegios (limpieza de tests y tareas del operador).

La referencia al producto es una FK compuesta `(tenant_id, product_id)`: las FK no pasan por
RLS, así que una FK simple dejaría colgar movimientos de un producto de otro comercio
conociendo su id. Para eso `products` lleva la restricción única `(tenant_id, id)`.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op
from app.core.rls import enable_tenant_rls

revision: str = "0006_inventory"
down_revision: str | None = "0005_catalog"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

KINDS = "'adjustment_in', 'adjustment_out', 'initial'"
INBOUND = "'adjustment_in', 'initial'"
OUTBOUND = "'adjustment_out'"
ADJUSTMENTS = "'adjustment_in', 'adjustment_out'"


def upgrade() -> None:
    op.create_unique_constraint("uq_products_tenant_id_id", "products", ["tenant_id", "id"])

    op.create_table(
        "stock_movements",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(30), nullable=False),
        sa.Column("quantity", sa.Numeric(14, 3), nullable=False),
        sa.Column("balance_after", sa.Numeric(14, 3), nullable=False),
        sa.Column("reason", sa.String(500)),
        sa.Column("reference_type", sa.String(30)),
        sa.Column("reference_id", sa.Uuid()),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("clock_timestamp()"),
            nullable=False,
        ),
        sa.CheckConstraint(f"kind IN ({KINDS})", name=op.f("ck_stock_movements_kind")),
        sa.CheckConstraint("quantity <> 0", name=op.f("ck_stock_movements_quantity_non_zero")),
        sa.CheckConstraint(
            f"(kind IN ({INBOUND}) AND quantity > 0) OR (kind IN ({OUTBOUND}) AND quantity < 0)",
            name=op.f("ck_stock_movements_quantity_sign"),
        ),
        sa.CheckConstraint(
            "balance_after >= 0", name=op.f("ck_stock_movements_balance_after_non_negative")
        ),
        sa.CheckConstraint(
            f"kind NOT IN ({ADJUSTMENTS}) OR btrim(coalesce(reason, '')) <> ''",
            name=op.f("ck_stock_movements_adjustment_reason"),
        ),
        sa.CheckConstraint(
            "(reference_type IS NULL) = (reference_id IS NULL)",
            name=op.f("ck_stock_movements_reference_pair"),
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_stock_movements_tenant_id_tenants")
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "product_id"],
            ["products.tenant_id", "products.id"],
            name="fk_stock_movements_tenant_id_product_id_products",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name=op.f("fk_stock_movements_created_by_users")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_stock_movements")),
    )
    op.create_index(
        "ix_stock_movements_tenant_id_product_id_created_at",
        "stock_movements",
        ["tenant_id", "product_id", "created_at"],
    )

    enable_tenant_rls("stock_movements")
    op.execute("REVOKE UPDATE, DELETE, TRUNCATE ON stock_movements FROM sc_app")


def downgrade() -> None:
    op.drop_table("stock_movements")
    op.drop_constraint("uq_products_tenant_id_id", "products", type_="unique")
