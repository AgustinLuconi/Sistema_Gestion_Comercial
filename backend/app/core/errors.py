"""Errores de negocio con código estable y su traducción a HTTP.

Un service lanza, por ejemplo, `Conflict("sku_taken")`; la API responde `409` con
`{"detail": "sku_taken"}`. El cuerpo lleva solo el código: nunca valores, mensajes ni detalles
internos. Por eso el código tiene que ser un identificador (`snake_case`), no un texto libre.

El estado sale de la clase: un módulo puede definir `class ProductNotFound(NotFound)` y
responde `404`. El handler se registra para `DomainError` y Starlette lo aplica a toda
subclase (mapeo por `isinstance`).
"""

import logging
import re

from fastapi import FastAPI, Request, status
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
    assert isinstance(exc, DomainError)
    logger.info(
        "domain_error method=%s path=%s status=%s code=%s",
        request.method,
        request.url.path,
        exc.status_code,
        exc.code,
    )
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.code})


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(DomainError, _domain_error_handler)
