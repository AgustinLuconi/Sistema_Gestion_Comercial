"""Ventas y caja: sesiones y movimientos de caja, ventas, ítems y pagos, con RLS.

Revision ID: 0008_sales
Revises: 0007_unique_initial_stock
Create Date: 2026-12-21

- Todas las tablas llevan RLS por comercio y FK compuestas `(tenant_id, …)`: las FK no pasan
  por RLS, así que una FK simple dejaría apuntar a una fila de otro comercio. Para eso
  `customers` recibe la restricción única `(tenant_id, id)`.
- Una sola caja abierta por persona y comercio: índice único parcial.
- `sc_app` no puede borrar ventas, ítems, pagos ni movimientos de caja, ni editar ítems, pagos
  y movimientos (solo agrega). Sí actualiza `sales` (anulación) y `cash_sessions` (cierre).
- El libro de stock suma los tipos `sale` y `sale_void`, que exigen referencia a la venta.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op
from app.core.rls import enable_tenant_rls

revision: str = "0008_sales"
down_revision: str | None = "0007_unique_initial_stock"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID_PK = sa.text("gen_random_uuid()")
NOW = sa.text("now()")
CLOCK = sa.text("clock_timestamp()")

OLD_KINDS = "'adjustment_in', 'adjustment_out', 'initial'"
OLD_INBOUND = "'adjustment_in', 'initial'"
OLD_OUTBOUND = "'adjustment_out'"
KINDS = "'adjustment_in', 'adjustment_out', 'initial', 'sale', 'sale_void'"
INBOUND = "'adjustment_in', 'initial', 'sale_void'"
OUTBOUND = "'adjustment_out', 'sale'"
REFERENCED = "'sale', 'sale_void'"


def _money(name: str, *, nullable: bool = False) -> sa.Column[object]:
    return sa.Column(name, sa.Numeric(14, 2), nullable=nullable)


def _tenant_fk(table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["tenant_id"], ["tenants.id"], name=op.f(f"fk_{table}_tenant_id_tenants")
    )


def _user_fk(table: str, column: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column], ["users.id"], name=op.f(f"fk_{table}_{column}_users"))


def _stock_checks(kinds: str, inbound: str, outbound: str) -> None:
    op.create_check_constraint(
        op.f("ck_stock_movements_kind"), "stock_movements", f"kind IN ({kinds})"
    )
    op.create_check_constraint(
        op.f("ck_stock_movements_quantity_sign"),
        "stock_movements",
        f"(kind IN ({inbound}) AND quantity > 0) OR (kind IN ({outbound}) AND quantity < 0)",
    )


def upgrade() -> None:
    # --- Libro de stock: tipos de venta ---------------------------------------------------------
    op.drop_constraint(op.f("ck_stock_movements_kind"), "stock_movements", type_="check")
    op.drop_constraint(op.f("ck_stock_movements_quantity_sign"), "stock_movements", type_="check")
    _stock_checks(KINDS, INBOUND, OUTBOUND)
    op.create_check_constraint(
        op.f("ck_stock_movements_reference_required"),
        "stock_movements",
        f"kind NOT IN ({REFERENCED}) OR reference_id IS NOT NULL",
    )

    op.create_unique_constraint("uq_customers_tenant_id_id", "customers", ["tenant_id", "id"])

    # --- Sesiones de caja -----------------------------------------------------------------------
    op.create_table(
        "cash_sessions",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(20), server_default="open", nullable=False),
        _money("opening_amount"),
        _money("counted_amount", nullable=True),
        _money("expected_amount", nullable=True),
        sa.Column("closing_notes", sa.String(500)),
        sa.Column("opened_at", sa.DateTime(timezone=True), server_default=NOW, nullable=False),
        sa.Column("closed_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("status IN ('open', 'closed')", name=op.f("ck_cash_sessions_status")),
        sa.CheckConstraint(
            "opening_amount >= 0", name=op.f("ck_cash_sessions_opening_amount_non_negative")
        ),
        sa.CheckConstraint(
            "(status = 'open' AND closed_at IS NULL AND counted_amount IS NULL "
            "AND expected_amount IS NULL) OR "
            "(status = 'closed' AND closed_at IS NOT NULL AND counted_amount IS NOT NULL "
            "AND expected_amount IS NOT NULL)",
            name=op.f("ck_cash_sessions_close_consistency"),
        ),
        sa.CheckConstraint(
            "counted_amount IS NULL OR counted_amount >= 0",
            name=op.f("ck_cash_sessions_counted_non_neg"),
        ),
        _tenant_fk("cash_sessions"),
        _user_fk("cash_sessions", "user_id"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cash_sessions")),
        sa.UniqueConstraint("tenant_id", "id", name="uq_cash_sessions_tenant_id_id"),
    )
    op.create_index(
        "uq_cash_sessions_tenant_id_user_id_open",
        "cash_sessions",
        ["tenant_id", "user_id"],
        unique=True,
        postgresql_where=sa.text("status = 'open'"),
    )
    op.create_index(
        "ix_cash_sessions_tenant_id_opened_at", "cash_sessions", ["tenant_id", "opened_at"]
    )

    # --- Movimientos de caja --------------------------------------------------------------------
    op.create_table(
        "cash_movements",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("session_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        _money("amount"),
        sa.Column("reason", sa.String(500), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=CLOCK, nullable=False),
        sa.CheckConstraint("kind IN ('cash_in', 'cash_out')", name=op.f("ck_cash_movements_kind")),
        sa.CheckConstraint("amount > 0", name=op.f("ck_cash_movements_amount_positive")),
        sa.CheckConstraint("btrim(reason) <> ''", name=op.f("ck_cash_movements_reason_not_blank")),
        _tenant_fk("cash_movements"),
        _user_fk("cash_movements", "created_by"),
        sa.ForeignKeyConstraint(
            ["tenant_id", "session_id"],
            ["cash_sessions.tenant_id", "cash_sessions.id"],
            name="fk_cash_movements_tenant_id_session_id_cash_sessions",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cash_movements")),
    )
    op.create_index(
        "ix_cash_movements_tenant_id_session_id", "cash_movements", ["tenant_id", "session_id"]
    )

    # --- Ventas ---------------------------------------------------------------------------------
    op.create_table(
        "sales",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("cash_session_id", sa.Uuid(), nullable=False),
        sa.Column("customer_id", sa.Uuid()),
        sa.Column("status", sa.String(20), server_default="completed", nullable=False),
        _money("total"),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=NOW, nullable=False),
        sa.Column("voided_at", sa.DateTime(timezone=True)),
        sa.Column("voided_by", sa.Uuid()),
        sa.Column("void_reason", sa.String(500)),
        sa.CheckConstraint("status IN ('completed', 'voided')", name=op.f("ck_sales_status")),
        sa.CheckConstraint("number > 0", name=op.f("ck_sales_number_positive")),
        sa.CheckConstraint("total >= 0", name=op.f("ck_sales_total_non_negative")),
        sa.CheckConstraint(
            "(status = 'completed' AND voided_at IS NULL AND voided_by IS NULL "
            "AND void_reason IS NULL) OR "
            "(status = 'voided' AND voided_at IS NOT NULL AND voided_by IS NOT NULL "
            "AND btrim(coalesce(void_reason, '')) <> '')",
            name=op.f("ck_sales_void_consistency"),
        ),
        _tenant_fk("sales"),
        _user_fk("sales", "created_by"),
        _user_fk("sales", "voided_by"),
        sa.ForeignKeyConstraint(
            ["tenant_id", "cash_session_id"],
            ["cash_sessions.tenant_id", "cash_sessions.id"],
            name="fk_sales_tenant_id_cash_session_id_cash_sessions",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "customer_id"],
            ["customers.tenant_id", "customers.id"],
            name="fk_sales_tenant_id_customer_id_customers",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_sales")),
        sa.UniqueConstraint("tenant_id", "id", name="uq_sales_tenant_id_id"),
        sa.UniqueConstraint("tenant_id", "number", name="uq_sales_tenant_id_number"),
    )
    op.create_index("ix_sales_tenant_id_cash_session_id", "sales", ["tenant_id", "cash_session_id"])
    op.create_index("ix_sales_tenant_id_created_at", "sales", ["tenant_id", "created_at"])

    # --- Ítems ----------------------------------------------------------------------------------
    op.create_table(
        "sale_items",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("sale_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=False),
        sa.Column("product_name", sa.String(200), nullable=False),
        sa.Column("product_sku", sa.String(64), nullable=False),
        sa.Column("quantity", sa.Numeric(14, 3), nullable=False),
        sa.Column("unit_price", sa.Numeric(14, 4), nullable=False),
        _money("line_total"),
        sa.CheckConstraint("quantity > 0", name=op.f("ck_sale_items_quantity_positive")),
        sa.CheckConstraint("unit_price >= 0", name=op.f("ck_sale_items_unit_price_non_negative")),
        sa.CheckConstraint("line_total >= 0", name=op.f("ck_sale_items_line_total_non_negative")),
        sa.CheckConstraint("position >= 0", name=op.f("ck_sale_items_position_non_negative")),
        _tenant_fk("sale_items"),
        sa.ForeignKeyConstraint(
            ["tenant_id", "sale_id"],
            ["sales.tenant_id", "sales.id"],
            name="fk_sale_items_tenant_id_sale_id_sales",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "product_id"],
            ["products.tenant_id", "products.id"],
            name="fk_sale_items_tenant_id_product_id_products",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_sale_items")),
        sa.UniqueConstraint("sale_id", "position", name="uq_sale_items_sale_id_position"),
    )
    op.create_index("ix_sale_items_tenant_id_sale_id", "sale_items", ["tenant_id", "sale_id"])

    # --- Pagos ----------------------------------------------------------------------------------
    op.create_table(
        "sale_payments",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("sale_id", sa.Uuid(), nullable=False),
        sa.Column("method", sa.String(20), nullable=False),
        _money("amount"),
        sa.CheckConstraint(
            "method IN ('cash', 'transfer', 'card')", name=op.f("ck_sale_payments_method")
        ),
        sa.CheckConstraint("amount > 0", name=op.f("ck_sale_payments_amount_positive")),
        _tenant_fk("sale_payments"),
        sa.ForeignKeyConstraint(
            ["tenant_id", "sale_id"],
            ["sales.tenant_id", "sales.id"],
            name="fk_sale_payments_tenant_id_sale_id_sales",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_sale_payments")),
        sa.UniqueConstraint("sale_id", "method", name="uq_sale_payments_sale_id_method"),
    )
    op.create_index("ix_sale_payments_tenant_id_sale_id", "sale_payments", ["tenant_id", "sale_id"])

    for table in ("cash_sessions", "cash_movements", "sales", "sale_items", "sale_payments"):
        enable_tenant_rls(table)
    op.execute("REVOKE DELETE, TRUNCATE ON cash_sessions, sales FROM sc_app")
    op.execute(
        "REVOKE UPDATE, DELETE, TRUNCATE ON cash_movements, sale_items, sale_payments FROM sc_app"
    )


def downgrade() -> None:
    for table in ("sale_payments", "sale_items", "sales", "cash_movements", "cash_sessions"):
        op.drop_table(table)
    op.drop_constraint("uq_customers_tenant_id_id", "customers", type_="unique")
    op.drop_constraint(
        op.f("ck_stock_movements_reference_required"), "stock_movements", type_="check"
    )
    op.drop_constraint(op.f("ck_stock_movements_kind"), "stock_movements", type_="check")
    op.drop_constraint(op.f("ck_stock_movements_quantity_sign"), "stock_movements", type_="check")
    # Un downgrade con movimientos de venta cargados falla aquí: hay que borrarlos antes.
    _stock_checks(OLD_KINDS, OLD_INBOUND, OLD_OUTBOUND)
