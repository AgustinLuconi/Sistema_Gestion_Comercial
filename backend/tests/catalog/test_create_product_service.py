"""`create_product` no descarta en silencio el stock inicial cuando no hay `after_insert`."""

from decimal import Decimal
from typing import Any, cast

import pytest

from app.core.uow import UnitOfWork
from app.modules.catalog.schemas import ProductCreate
from app.modules.catalog.service import create_product
from tests.catalog.conftest import product_body


def _data(**over: Any) -> ProductCreate:
    return ProductCreate.model_validate(
        product_body("00000000-0000-0000-0000-000000000001", **over)
    )


async def test_initial_stock_without_hook_is_a_programming_error() -> None:
    # Falla antes de tocar la sesión: el uow no se usa.
    uow = cast(UnitOfWork, None)
    with pytest.raises(ValueError, match="after_insert"):
        await create_product(uow, _data(initial_stock="5"))


def test_zero_initial_stock_is_valid_input_without_hook() -> None:
    assert _data(initial_stock="0").initial_stock == Decimal(0)
    assert _data().initial_stock == Decimal(0)
