"""Consultas y escrituras del libro de movimientos (solo agrega: nunca actualiza ni borra)."""

from uuid import UUID

from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.pagination import PageParams, paginate, total_count
from app.modules.inventory.models import StockMovement


class StockMovementRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def add(self, movement: StockMovement) -> None:
        self.session.add(movement)
        await self.session.flush()

    async def any_for_product(self, product_id: UUID) -> bool:
        return bool(
            await self.session.scalar(
                select(exists().where(StockMovement.product_id == product_id))
            )
        )

    async def list_for_product(
        self, product_id: UUID, params: PageParams
    ) -> tuple[list[StockMovement], int]:
        """Movimientos del producto, del más nuevo al más viejo."""
        stmt = (
            select(StockMovement)
            .where(StockMovement.product_id == product_id)
            .order_by(StockMovement.created_at.desc(), StockMovement.id.desc())
        )
        items = list((await self.session.scalars(paginate(stmt, params))).all())
        return items, await total_count(self.session, stmt)
