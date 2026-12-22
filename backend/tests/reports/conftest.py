"""Ayudas de los tests de reportes."""

from tests.parties.conftest import World, world  # noqa: F401  (fixture compartida)

__all__ = ["World", "world"]

REPORTS = "/api/v1/reports"
