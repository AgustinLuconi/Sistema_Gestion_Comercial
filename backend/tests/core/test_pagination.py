"""Paginación (`PageParams`, `Page`, `paginate`, `total_count`) y escape de `ILIKE`."""

from typing import Annotated

import httpx
import pytest
from fastapi import Depends, FastAPI
from sqlalchemy import String, Values, column, select, values

from app.core.db import tenant_session
from app.core.pagination import Page, PageParams, escape_like, paginate, total_count

WORDS = ["50% off", "5_0 promo", "back\\slash", "plain", "100%", "under_score"]


def _words() -> Values:
    return values(column("word", String), name="words").data([(w,) for w in WORDS])


# --- PageParams ------------------------------------------------------------------------------


@pytest.fixture
async def client() -> httpx.AsyncClient:
    app = FastAPI()

    @app.get("/items")
    async def items(params: Annotated[PageParams, Depends()]) -> dict[str, int]:
        return {"page": params.page, "page_size": params.page_size, "offset": params.offset}

    transport = httpx.ASGITransport(app=app)
    return httpx.AsyncClient(transport=transport, base_url="http://test")


async def test_defaults(client: httpx.AsyncClient) -> None:
    async with client:
        response = await client.get("/items")

    assert response.status_code == 200
    assert response.json() == {"page": 1, "page_size": 50, "offset": 0}


async def test_accepts_limits(client: httpx.AsyncClient) -> None:
    async with client:
        top = await client.get("/items", params={"page": 1_000_000})
        small = await client.get("/items", params={"page": 3, "page_size": 1})
        large = await client.get("/items", params={"page": 2, "page_size": 200})

    assert top.json()["offset"] == 999_999 * 50
    assert small.json() == {"page": 3, "page_size": 1, "offset": 2}
    assert large.json() == {"page": 2, "page_size": 200, "offset": 200}


@pytest.mark.parametrize(
    "query",
    [
        {"page_size": 0},
        {"page_size": 201},
        {"page_size": 100000},
        {"page": 0},
        {"page": 1_000_001},
        {"page": 10**17},
        {"page": -1},
        {"page": "abc"},
    ],
)
async def test_out_of_range_gives_422(client: httpx.AsyncClient, query: dict[str, object]) -> None:
    async with client:
        response = await client.get("/items", params=query)  # type: ignore[arg-type]

    assert response.status_code == 422


@pytest.mark.parametrize(("page", "page_size"), [(0, 50), (1_000_001, 50), (1, 0), (1, 201)])
def test_direct_construction_is_validated(page: int, page_size: int) -> None:
    with pytest.raises(ValueError):
        PageParams(page=page, page_size=page_size)


# --- paginate / total_count / Page -----------------------------------------------------------


async def test_paginate_applies_offset_and_limit_and_total_ignores_page(
    migrated_db: None,
) -> None:
    words = _words()
    stmt = select(words.c.word).order_by(words.c.word)
    params = PageParams(page=2, page_size=4)

    async with tenant_session() as session:
        items = list((await session.scalars(paginate(stmt, params))).all())
        total = await total_count(session, stmt)
        # Aunque reciba la consulta ya paginada, el total cuenta todas las filas.
        total_of_paginated = await total_count(session, paginate(stmt, params))

    assert items == sorted(WORDS)[4:]
    assert total == len(WORDS)
    assert total_of_paginated == len(WORDS)

    page = Page[str](items=items, total=total, page=params.page, page_size=params.page_size)
    assert page.model_dump() == {"items": items, "total": 6, "page": 2, "page_size": 4}


# --- escape_like ----------------------------------------------------------------------------


def test_escape_like_escapes_wildcards_and_backslash() -> None:
    assert escape_like("50%_\\") == "50\\%\\_\\\\"
    assert escape_like("plain text") == "plain text"


@pytest.mark.parametrize(
    ("q", "expected"),
    [
        ("%", ["100%", "50% off"]),
        ("_", ["5_0 promo", "under_score"]),
        ("\\", ["back\\slash"]),
        ("PLAIN", ["plain"]),
        ("5_", ["5_0 promo"]),
    ],
)
async def test_search_with_escaped_pattern_matches_literal_characters(
    migrated_db: None, q: str, expected: list[str]
) -> None:
    words = _words()
    stmt = (
        select(words.c.word)
        .where(words.c.word.ilike(f"%{escape_like(q)}%", escape="\\"))
        .order_by(words.c.word)
    )

    async with tenant_session() as session:
        found = list((await session.scalars(stmt)).all())

    assert found == expected
