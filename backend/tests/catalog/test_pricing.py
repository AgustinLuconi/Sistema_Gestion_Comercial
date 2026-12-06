import json
from decimal import Decimal
from pathlib import Path

import pytest

from app.modules.catalog.pricing import compute_sale_price

VECTORS_PATH = Path(__file__).resolve().parents[3] / "contracts" / "pricing-vectors.json"
VECTORS = json.loads(VECTORS_PATH.read_text(encoding="utf-8"))
FIELDS = ("cost", "markup_pct", "iva_pct", "ganancias_pct", "iibb_pct", "otros_pct")


def test_vectors_cover_required_cases() -> None:
    assert len(VECTORS) >= 9
    for v in VECTORS:
        assert all(isinstance(v[k], str) for k in (*FIELDS, "sale_price"))


@pytest.mark.parametrize("vector", VECTORS, ids=[v["name"] for v in VECTORS])
def test_compute_sale_price_matches_shared_vectors(vector: dict[str, str]) -> None:
    result = compute_sale_price(*(Decimal(vector[k]) for k in FIELDS))
    assert str(result) == vector["sale_price"]


@pytest.mark.parametrize("field", FIELDS)
def test_negative_argument_raises_value_error(field: str) -> None:
    args = {k: Decimal("1") for k in FIELDS}
    args[field] = Decimal("-0.0001")
    with pytest.raises(ValueError):
        compute_sale_price(*args.values())
