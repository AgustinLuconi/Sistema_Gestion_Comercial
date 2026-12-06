from dataclasses import dataclass

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import Role
from tests.factories import Member, add_member, add_tenant


@dataclass
class World:
    owner: Member
    admin: Member
    cashier: Member
    other_owner: Member  # dueño de otro comercio


@pytest.fixture
async def world(admin_db: AsyncSession) -> World:
    a = await add_tenant(admin_db, "comercio-a", "Comercio A")
    b = await add_tenant(admin_db, "comercio-b", "Comercio B")
    world = World(
        owner=await add_member(admin_db, a, "owner@a.com", Role.owner),
        admin=await add_member(admin_db, a, "admin@a.com", Role.admin),
        cashier=await add_member(admin_db, a, "cashier@a.com", Role.cashier),
        other_owner=await add_member(admin_db, b, "owner@b.com", Role.owner),
    )
    await admin_db.commit()
    return world
