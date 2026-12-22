"""Compras: órdenes de compra, sus ítems y las recepciones, con RLS.

Revision ID: 0009_purchasing
Revises: 0008_sales
Create Date: 2026-12-22

- Todas las tablas llevan RLS por comercio y FK compuestas `(tenant_id, …)`.
- `sc_app` no borra órdenes ni recepciones, ni edita recepciones (solo agrega). Sí borra ítems de
  orden: un borrador reemplaza su lista de ítems (la aplicación solo lo hace en borrador).
- El libro de stock suma el tipo `purchase_receipt` (entrada), que exige referencia a la
  recepción.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op
from app.core.rls import enable_tenant_rls

revision: str = "0009_purchasing"
down_revision: str | None = "0008_sales"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID_PK = sa.text("gen_random_uuid()")
NOW = sa.text("now()")
CLOCK = sa.text("clock_timestamp()")

OLD_KINDS = "'adjustment_in', 'adjustment_out', 'initial', 'sale', 'sale_void'"
OLD_INBOUND = "'adjustment_in', 'initial', 'sale_void'"
OLD_REFERENCED = "'sale', 'sale_void'"
KINDS = "'adjustment_in', 'adjustment_out', 'initial', 'purchase_receipt', 'sale', 'sale_void'"
INBOUND = "'adjustment_in', 'initial', 'purchase_receipt', 'sale_void'"
OUTBOUND = "'adjustment_out', 'sale'"
REFERENCED = "'purchase_receipt', 'sale', 'sale_void'"

TABLES = ("purchase_orders", "purchase_order_items", "purchase_receipts", "purchase_receipt_items")


def _qty(name: str) -> sa.Column[object]:
    return sa.Column(name, sa.Numeric(14, 3), nullable=False)


def _tenant_fk(table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["tenant_id"], ["tenants.id"], name=op.f(f"fk_{table}_tenant_id_tenants")
    )


def _user_fk(table: str, column: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column], ["users.id"], name=op.f(f"fk_{table}_{column}_users"))


def _stock_checks(kinds: str, inbound: str, referenced: str) -> None:
    op.create_check_constraint(
        op.f("ck_stock_movements_kind"), "stock_movements", f"kind IN ({kinds})"
    )
    op.create_check_constraint(
        op.f("ck_stock_movements_quantity_sign"),
        "stock_movements",
        f"(kind IN ({inbound}) AND quantity > 0) OR (kind IN ({OUTBOUND}) AND quantity < 0)",
    )
    op.create_check_constraint(
        op.f("ck_stock_movements_reference_required"),
        "stock_movements",
        f"kind NOT IN ({referenced}) OR reference_id IS NOT NULL",
    )


def _drop_stock_checks() -> None:
    for name in ("kind", "quantity_sign", "reference_required"):
        op.drop_constraint(op.f(f"ck_stock_movements_{name}"), "stock_movements", type_="check")


def upgrade() -> None:
    # --- Libro de stock: recepción de compras ---------------------------------------------------
    _drop_stock_checks()
    _stock_checks(KINDS, INBOUND, REFERENCED)

    # --- Órdenes --------------------------------------------------------------------------------
    op.create_table(
        "purchase_orders",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("supplier_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(30), server_default="draft", nullable=False),
        sa.Column("currency", sa.String(3), server_default="ARS", nullable=False),
        sa.Column("exchange_rate", sa.Numeric(14, 4), server_default="1", nullable=False),
        sa.Column("expected_date", sa.Date()),
        sa.Column("notes", sa.String(2000)),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=NOW, nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=NOW, nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True)),
        sa.Column("cancelled_at", sa.DateTime(timezone=True)),
        sa.Column("cancel_reason", sa.String(500)),
        sa.CheckConstraint(
            "status IN ('draft', 'sent', 'partially_received', 'received', 'cancelled')",
            name=op.f("ck_purchase_orders_status"),
        ),
        sa.CheckConstraint("currency IN ('ARS', 'USD')", name=op.f("ck_purchase_orders_currency")),
        sa.CheckConstraint("number > 0", name=op.f("ck_purchase_orders_number_positive")),
        sa.CheckConstraint(
            "exchange_rate > 0", name=op.f("ck_purchase_orders_exchange_rate_positive")
        ),
        sa.CheckConstraint(
            "currency <> 'ARS' OR exchange_rate = 1", name=op.f("ck_purchase_orders_ars_rate_one")
        ),
        sa.CheckConstraint(
            "(status = 'cancelled' AND cancelled_at IS NOT NULL "
            "AND btrim(coalesce(cancel_reason, '')) <> '') OR "
            "(status <> 'cancelled' AND cancelled_at IS NULL AND cancel_reason IS NULL)",
            name=op.f("ck_purchase_orders_cancel_consistency"),
        ),
        sa.CheckConstraint(
            "status IN ('draft', 'cancelled') OR sent_at IS NOT NULL",
            name=op.f("ck_purchase_orders_sent_consistency"),
        ),
        _tenant_fk("purchase_orders"),
        _user_fk("purchase_orders", "created_by"),
        sa.ForeignKeyConstraint(
            ["tenant_id", "supplier_id"],
            ["suppliers.tenant_id", "suppliers.id"],
            name="fk_purchase_orders_tenant_id_supplier_id_suppliers",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_purchase_orders")),
        sa.UniqueConstraint("tenant_id", "id", name="uq_purchase_orders_tenant_id_id"),
        sa.UniqueConstraint("tenant_id", "number", name="uq_purchase_orders_tenant_id_number"),
    )
    op.create_index(
        "ix_purchase_orders_tenant_id_created_at", "purchase_orders", ["tenant_id", "created_at"]
    )
    op.create_index(
        "ix_purchase_orders_tenant_id_supplier_id", "purchase_orders", ["tenant_id", "supplier_id"]
    )

    # --- Ítems ----------------------------------------------------------------------------------
    op.create_table(
        "purchase_order_items",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("order_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=False),
        _qty("quantity"),
        sa.Column("unit_cost", sa.Numeric(14, 4), nullable=False),
        sa.Column("received_quantity", sa.Numeric(14, 3), server_default="0", nullable=False),
        sa.CheckConstraint("quantity > 0", name=op.f("ck_purchase_order_items_quantity_positive")),
        sa.CheckConstraint(
            "unit_cost >= 0", name=op.f("ck_purchase_order_items_unit_cost_non_negative")
        ),
        sa.CheckConstraint(
            "position >= 0", name=op.f("ck_purchase_order_items_position_non_negative")
        ),
        sa.CheckConstraint(
            "received_quantity >= 0 AND received_quantity <= quantity",
            name=op.f("ck_purchase_order_items_received_within_quantity"),
        ),
        _tenant_fk("purchase_order_items"),
        sa.ForeignKeyConstraint(
            ["tenant_id", "order_id"],
            ["purchase_orders.tenant_id", "purchase_orders.id"],
            name="fk_purchase_order_items_tenant_id_order_id_purchase_orders",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "product_id"],
            ["products.tenant_id", "products.id"],
            name="fk_purchase_order_items_tenant_id_product_id_products",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_purchase_order_items")),
        sa.UniqueConstraint("tenant_id", "id", name="uq_purchase_order_items_tenant_id_id"),
        sa.UniqueConstraint("order_id", "product_id", name="uq_purchase_order_items_order_product"),
        sa.UniqueConstraint("order_id", "position", name="uq_purchase_order_items_order_position"),
    )
    op.create_index(
        "ix_purchase_order_items_tenant_id_order_id",
        "purchase_order_items",
        ["tenant_id", "order_id"],
    )

    # --- Recepciones ----------------------------------------------------------------------------
    op.create_table(
        "purchase_receipts",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("order_id", sa.Uuid(), nullable=False),
        sa.Column("notes", sa.String(2000)),
        sa.Column("received_by", sa.Uuid(), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), server_default=CLOCK, nullable=False),
        _tenant_fk("purchase_receipts"),
        _user_fk("purchase_receipts", "received_by"),
        sa.ForeignKeyConstraint(
            ["tenant_id", "order_id"],
            ["purchase_orders.tenant_id", "purchase_orders.id"],
            name="fk_purchase_receipts_tenant_id_order_id_purchase_orders",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_purchase_receipts")),
        sa.UniqueConstraint("tenant_id", "id", name="uq_purchase_receipts_tenant_id_id"),
    )
    op.create_index(
        "ix_purchase_receipts_tenant_id_order_id", "purchase_receipts", ["tenant_id", "order_id"]
    )

    op.create_table(
        "purchase_receipt_items",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("receipt_id", sa.Uuid(), nullable=False),
        sa.Column("order_item_id", sa.Uuid(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=False),
        _qty("quantity"),
        sa.Column("cost_updated", sa.Boolean(), server_default="false", nullable=False),
        sa.CheckConstraint(
            "quantity > 0", name=op.f("ck_purchase_receipt_items_quantity_positive")
        ),
        _tenant_fk("purchase_receipt_items"),
        sa.ForeignKeyConstraint(
            ["tenant_id", "receipt_id"],
            ["purchase_receipts.tenant_id", "purchase_receipts.id"],
            name="fk_purchase_receipt_items_tenant_id_receipt_id_receipts",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "order_item_id"],
            ["purchase_order_items.tenant_id", "purchase_order_items.id"],
            name="fk_purchase_receipt_items_tenant_id_order_item_id_items",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_purchase_receipt_items")),
        sa.UniqueConstraint("receipt_id", "order_item_id", name="uq_purchase_receipt_items_line"),
    )
    op.create_index(
        "ix_purchase_receipt_items_tenant_id_receipt_id",
        "purchase_receipt_items",
        ["tenant_id", "receipt_id"],
    )

    for table in TABLES:
        enable_tenant_rls(table)
    op.execute("REVOKE DELETE, TRUNCATE ON purchase_orders FROM sc_app")
    op.execute("REVOKE TRUNCATE ON purchase_order_items FROM sc_app")
    op.execute(
        "REVOKE UPDATE, DELETE, TRUNCATE ON purchase_receipts, purchase_receipt_items FROM sc_app"
    )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    # Un downgrade con recepciones cargadas falla aquí: hay que borrar esos movimientos antes.
    _drop_stock_checks()
    _stock_checks(OLD_KINDS, OLD_INBOUND, OLD_REFERENCED)
