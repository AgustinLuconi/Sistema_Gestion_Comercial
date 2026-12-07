"""Errores de dominio: código estable en `{"detail": code}` y estado HTTP según la subclase."""

import httpx
import pytest
from fastapi import FastAPI

from app.core.errors import (
    BadRequest,
    Conflict,
    DomainError,
    Invalid,
    NotFound,
    register_error_handlers,
)
from app.main import create_app


class ProductNotFound(NotFound):
    """Subclase de un módulo: hereda el estado de `NotFound`."""


def _app() -> FastAPI:
    app = FastAPI()
    register_error_handlers(app)
    errors: dict[str, DomainError] = {
        "not-found": NotFound("thing_not_found"),
        "conflict": Conflict("sku_taken"),
        "invalid": Invalid("price_below_cost"),
        "bad-request": BadRequest("hidden_field"),
        "subclass": ProductNotFound("product_not_found"),
        "base": DomainError("generic_error"),
    }

    @app.get("/raise/{kind}")
    async def raise_error(kind: str) -> None:
        raise errors[kind]

    return app


@pytest.fixture
async def client() -> httpx.AsyncClient:
    transport = httpx.ASGITransport(app=_app())
    return httpx.AsyncClient(transport=transport, base_url="http://test")


@pytest.mark.parametrize(
    ("kind", "status", "code"),
    [
        ("not-found", 404, "thing_not_found"),
        ("conflict", 409, "sku_taken"),
        ("invalid", 422, "price_below_cost"),
        ("bad-request", 400, "hidden_field"),
        ("subclass", 404, "product_not_found"),
        ("base", 400, "generic_error"),
    ],
)
async def test_domain_errors_map_to_status_and_code(
    client: httpx.AsyncClient, kind: str, status: int, code: str
) -> None:
    async with client:
        response = await client.get(f"/raise/{kind}")

    assert response.status_code == status
    assert response.json() == {"detail": code}


def test_error_keeps_its_code() -> None:
    error = Conflict("sku_taken")

    assert error.code == "sku_taken"
    assert error.status_code == 409
    assert isinstance(error, DomainError)


@pytest.mark.parametrize("code", ["", "Sku taken", "costo 12.50 inválido", "sku-taken", "1abc"])
def test_code_must_be_a_stable_identifier(code: str) -> None:
    """El código es un identificador, no un mensaje: así no puede arrastrar valores."""
    with pytest.raises(ValueError):
        NotFound(code)


def test_create_app_registers_the_handlers() -> None:
    assert DomainError in create_app().exception_handlers


def _validation_app() -> FastAPI:
    from decimal import Decimal

    from pydantic import BaseModel, Field

    class Body(BaseModel):
        amount: Decimal = Field(ge=0, allow_inf_nan=False)
        ratio: float = Field(allow_inf_nan=False)

    app = FastAPI()
    register_error_handlers(app)

    @app.post("/echo")
    async def echo(body: Body) -> dict[str, str]:
        return {"ok": "yes"}

    return app


@pytest.mark.parametrize("token", ["NaN", "Infinity", "-Infinity", "1e400"])
async def test_non_finite_json_number_is_422_not_500(token: str) -> None:
    """`json.loads` acepta `NaN`/`Infinity` (y `1e400` da `inf`): el 422 que repite esa entrada
    no debe romper al serializarse como JSON (antes daba 500)."""
    transport = httpx.ASGITransport(app=_validation_app(), raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post(
            "/echo",
            content=f'{{"amount": {token}, "ratio": {token}}}',
            headers={"Content-Type": "application/json"},
        )
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert [error["loc"] for error in detail] == [["body", "amount"], ["body", "ratio"]]
    assert all("input" not in error for error in detail)
    assert token not in response.text.replace('"amount"', "")


async def test_validation_errors_keep_fastapi_shape() -> None:
    transport = httpx.ASGITransport(app=_validation_app())
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post("/echo", json={"amount": "-1", "ratio": 1})
    assert response.status_code == 422
    [error] = response.json()["detail"]
    assert error["loc"] == ["body", "amount"]
    assert error["type"] == "greater_than_equal"
    assert "input" not in error
    assert "-1" not in error["msg"]


async def test_validation_errors_never_echo_the_input() -> None:
    secret = "contraseña-" + "x" * 196  # 207 caracteres
    assert len(secret) == 207
    transport = httpx.ASGITransport(app=_validation_app())
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post("/echo", json={"amount": secret, "ratio": "nan"})
    assert response.status_code == 422
    assert secret not in response.text
    assert "nan" not in response.text.replace("number", "")
    errors = response.json()["detail"]
    assert [error["loc"] for error in errors] == [["body", "amount"], ["body", "ratio"]]
    assert all(error["type"] and error["msg"] and "input" not in error for error in errors)


async def test_login_with_overlong_password_does_not_echo_it() -> None:
    password = "p4ss-" + "z" * 202  # 207 caracteres
    transport = httpx.ASGITransport(app=create_app())
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post(
            "/api/v1/auth/login", json={"email": "a@b.com", "password": password}
        )
    assert response.status_code == 422
    assert password not in response.text
    assert "zzzz" not in response.text
    [error] = response.json()["detail"]
    assert error["loc"] == ["body", "password"]
    assert error["type"] == "string_too_long"
    assert error["msg"]
