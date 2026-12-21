"""Errores de negocio con código estable y su traducción a HTTP.

Un service lanza, por ejemplo, `Conflict("sku_taken")`; la API responde `409` con
`{"detail": "sku_taken"}`. El cuerpo lleva solo el código: nunca valores, mensajes ni detalles
internos. Por eso el código tiene que ser un identificador (`snake_case`), no un texto libre.

El estado sale de la clase: un módulo puede definir `class ProductNotFound(NotFound)` y
responde `404`. El handler se registra para `DomainError` y Starlette lo aplica a toda
subclase (mapeo por `isinstance`).
"""

import logging
import math
import re
from typing import Any, cast

from fastapi import FastAPI, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

logger = logging.getLogger(__name__)

_CODE = re.compile(r"[a-z][a-z0-9_]*")


class DomainError(Exception):
    """Error de negocio. Sin subclase específica responde `400`."""

    status_code: int = status.HTTP_400_BAD_REQUEST

    def __init__(self, code: str) -> None:
        if not _CODE.fullmatch(code):
            raise ValueError(f"código de error inválido: {code!r} (usar snake_case)")
        super().__init__(code)
        self.code = code


class NotFound(DomainError):
    status_code = status.HTTP_404_NOT_FOUND


class Conflict(DomainError):
    status_code = status.HTTP_409_CONFLICT


class Invalid(DomainError):
    status_code = status.HTTP_422_UNPROCESSABLE_CONTENT


class BadRequest(DomainError):
    status_code = status.HTTP_400_BAD_REQUEST


async def _domain_error_handler(request: Request, exc: Exception) -> JSONResponse:
    # Starlette solo llama a este handler con `DomainError` (registrado por clase); `cast` en
    # vez de `assert`, que con `python -O` desaparece.
    error = cast(DomainError, exc)
    logger.info(
        "domain_error method=%s path=%s status=%s code=%s",
        request.method,
        request.url.path,
        error.status_code,
        error.code,
    )
    return JSONResponse(status_code=error.status_code, content={"detail": error.code})


def _json_safe(value: Any) -> Any:
    """Reemplaza `NaN` e infinitos (que JSON no admite) por su texto, recursivamente."""
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    if isinstance(value, dict):
        return {key: _json_safe(item) for key, item in value.items()}
    if isinstance(value, list | tuple):
        return [_json_safe(item) for item in value]
    return value


async def _validation_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """El 422 de FastAPI sin repetir la entrada del cliente.

    El manejador por defecto devuelve `input` en cada error: una contraseña de login demasiado
    larga o cualquier valor enviado saldría en la respuesta. Se conservan `type`, `loc`, `msg`
    y `ctx` (los límites de la regla, sin la excepción original); `input` no se devuelve.
    `json.loads` acepta `NaN` e `Infinity` (y `1e400` da `inf`): `_json_safe` evita el 500 al
    serializar lo que quede.
    """
    validation = cast(RequestValidationError, exc)
    errors = []
    for error in validation.errors():
        clean = {key: value for key, value in error.items() if key not in {"input", "ctx"}}
        ctx = error.get("ctx")
        if ctx:
            clean["ctx"] = {key: value for key, value in ctx.items() if key != "error"}
        errors.append(clean)
    detail = _json_safe(jsonable_encoder(errors))
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, content={"detail": detail}
    )


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(DomainError, _domain_error_handler)
    app.add_exception_handler(RequestValidationError, _validation_error_handler)
