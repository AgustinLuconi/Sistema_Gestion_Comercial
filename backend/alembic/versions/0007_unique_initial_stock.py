"""Un solo movimiento `initial` por producto, también a nivel de base.

Revision ID: 0007_unique_initial_stock
Revises: 0006_inventory
Create Date: 2026-12-21

El service ya rechaza un segundo stock inicial (`409 initial_not_allowed`, con el producto
bloqueado `FOR UPDATE`). Este índice único parcial es la defensa en profundidad: un error futuro
en el service, o una escritura directa, no puede dejar dos stocks iniciales en un producto.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0007_unique_initial_stock"
down_revision: str | None = "0006_inventory"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

INDEX = "uq_stock_movements_tenant_id_product_id_initial"


def upgrade() -> None:
    op.create_index(
        INDEX,
        "stock_movements",
        ["tenant_id", "product_id"],
        unique=True,
        postgresql_where=sa.text("kind = 'initial'"),
    )


def downgrade() -> None:
    op.drop_index(INDEX, table_name="stock_movements")
