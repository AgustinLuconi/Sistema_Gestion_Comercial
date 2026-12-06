"""Proveedores y clientes, con RLS y documento único entre los no borrados.

Revision ID: 0004_parties
Revises: 0003_admin_sequences
Create Date: 2026-12-06

Los privilegios por defecto de `docker/db/init/01-roles.sql` dan a `sc_app` CRUD sobre toda tabla
que cree `sc_owner` y a `sc_admin` los suyos: no hace falta GRANT. Las claves son `uuid` (sin
secuencias). El borrado es lógico (`deleted_at`); los índices únicos son parciales para liberar
el documento al borrar.
"""

from collections.abc import Sequence
from datetime import datetime

import sqlalchemy as sa

from alembic import op
from app.core.rls import enable_tenant_rls

revision: str = "0004_parties"
down_revision: str | None = "0003_admin_sequences"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID_PK = sa.text("gen_random_uuid()")
NOW = sa.text("now()")


def _timestamp(name: str) -> sa.Column[datetime]:
    return sa.Column(name, sa.DateTime(timezone=True), server_default=NOW, nullable=False)


def _status_check(table: str) -> sa.CheckConstraint:
    return sa.CheckConstraint("status IN ('active', 'inactive')", name=op.f(f"ck_{table}_status"))


def upgrade() -> None:
    op.create_table(
        "suppliers",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("contact_name", sa.String(200)),
        sa.Column("email", sa.String(254)),
        sa.Column("phone", sa.String(50)),
        sa.Column("address", sa.String(300)),
        sa.Column("category", sa.String(100)),
        sa.Column("tax_id", sa.String(11)),
        sa.Column("payment_terms", sa.String(200)),
        sa.Column("website", sa.String(300)),
        sa.Column("notes", sa.String(2000)),
        sa.Column("status", sa.String(20), server_default="active", nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        _timestamp("created_at"),
        _timestamp("updated_at"),
        _status_check("suppliers"),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_suppliers_tenant_id_tenants")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_suppliers")),
    )
    op.create_index(
        "uq_suppliers_tenant_id_tax_id",
        "suppliers",
        ["tenant_id", "tax_id"],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL AND tax_id IS NOT NULL"),
    )
    op.create_index("ix_suppliers_tenant_id_name", "suppliers", ["tenant_id", "name"])

    op.create_table(
        "customers",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("email", sa.String(254)),
        sa.Column("phone", sa.String(50)),
        sa.Column("address", sa.String(300)),
        sa.Column("city", sa.String(100)),
        sa.Column("postal_code", sa.String(20)),
        sa.Column("doc_type", sa.String(10)),
        sa.Column("doc_number", sa.String(20)),
        sa.Column(
            "iva_condition", sa.String(30), server_default="consumidor_final", nullable=False
        ),
        sa.Column("category", sa.String(20), server_default="Nuevo", nullable=False),
        sa.Column("credit_limit", sa.Numeric(14, 2), server_default=sa.text("0"), nullable=False),
        sa.Column("payment_terms", sa.String(200)),
        sa.Column("notes", sa.String(2000)),
        sa.Column("status", sa.String(20), server_default="active", nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        _timestamp("created_at"),
        _timestamp("updated_at"),
        _status_check("customers"),
        sa.CheckConstraint(
            "iva_condition IN ('responsable_inscripto', 'monotributo', 'exento', "
            "'consumidor_final')",
            name=op.f("ck_customers_iva_condition"),
        ),
        sa.CheckConstraint(
            "category IN ('VIP', 'Premium', 'Regular', 'Nuevo')",
            name=op.f("ck_customers_category"),
        ),
        sa.CheckConstraint(
            "doc_type IS NULL OR doc_type IN ('cuit', 'cuil', 'dni')",
            name=op.f("ck_customers_doc_type"),
        ),
        sa.CheckConstraint(
            "(doc_type IS NULL) = (doc_number IS NULL)", name=op.f("ck_customers_document_complete")
        ),
        sa.CheckConstraint(
            "credit_limit >= 0", name=op.f("ck_customers_credit_limit_non_negative")
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_customers_tenant_id_tenants")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_customers")),
    )
    op.create_index(
        "uq_customers_tenant_id_doc_type_doc_number",
        "customers",
        ["tenant_id", "doc_type", "doc_number"],
        unique=True,
        postgresql_where=sa.text(
            "deleted_at IS NULL AND doc_type IS NOT NULL AND doc_number IS NOT NULL"
        ),
    )
    op.create_index("ix_customers_tenant_id_name", "customers", ["tenant_id", "name"])

    enable_tenant_rls("suppliers")
    enable_tenant_rls("customers")


def downgrade() -> None:
    op.drop_table("customers")
    op.drop_table("suppliers")
