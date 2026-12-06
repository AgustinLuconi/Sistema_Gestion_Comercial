"""`changed_fields`: el diff que se guarda en `audit_log.data`."""

import json
import uuid
from decimal import Decimal

import pytest

from app.core.audit import changed_fields


def test_only_changed_fields_are_reported() -> None:
    old = {"name": "Yerba", "cost": Decimal("100.0000"), "markup": Decimal("30"), "sku": "A1"}
    new = {"name": "Yerba", "cost": Decimal("120.5000"), "markup": Decimal("30.0000"), "sku": "A2"}

    diff = changed_fields(old, new, ["name", "cost", "markup", "sku"])

    assert diff == {
        "cost": {"old": "100.0000", "new": "120.5000"},
        "sku": {"old": "A1", "new": "A2"},
    }


def test_decimal_is_text_and_result_is_json() -> None:
    diff = changed_fields({"price": Decimal("1.10")}, {"price": Decimal("2.2050")}, ["price"])

    assert diff == {"price": {"old": "1.10", "new": "2.2050"}}
    assert json.loads(json.dumps(diff)) == diff


def test_fields_outside_the_list_are_ignored() -> None:
    diff = changed_fields({"a": 1, "secret": "x"}, {"a": 1, "secret": "y"}, ["a"])

    assert diff == {}


def test_none_and_other_types() -> None:
    supplier = uuid.uuid4()
    diff = changed_fields(
        {"supplier_id": None, "active": True, "stock_min": None},
        {"supplier_id": supplier, "active": False, "stock_min": None},
        ["supplier_id", "active", "stock_min"],
    )

    assert diff == {
        "supplier_id": {"old": None, "new": str(supplier)},
        "active": {"old": True, "new": False},
    }


def test_missing_field_is_an_error() -> None:
    """Un nombre de campo mal escrito no puede pasar en silencio como 'sin cambios'."""
    with pytest.raises(KeyError):
        changed_fields({"cost": 1}, {"cost": 1}, ["cots"])
