import json
from decimal import Decimal, localcontext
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


@pytest.mark.parametrize("field", FIELDS)
@pytest.mark.parametrize("bad", ["NaN", "sNaN", "Infinity", "-Infinity"])
def test_non_finite_argument_raises_value_error(field: str, bad: str) -> None:
    args = {k: Decimal("1") for k in FIELDS}
    args[field] = Decimal(bad)
    with pytest.raises(ValueError):
        compute_sale_price(*args.values())


@pytest.mark.parametrize("field", FIELDS)
@pytest.mark.parametrize("bad", [1, 1.5, "1", None])
def test_non_decimal_argument_raises_type_error(field: str, bad: object) -> None:
    args: dict[str, object] = {k: Decimal("1") for k in FIELDS}
    args[field] = bad
    with pytest.raises(TypeError):
        compute_sale_price(*args.values())  # type: ignore[arg-type]


def test_result_does_not_depend_on_the_callers_context() -> None:
    """Con una precisión global baja (o trampas extra) el resultado es el mismo."""
    vector = VECTORS[0]
    args = [Decimal(vector[k]) for k in FIELDS]
    with localcontext() as ctx:
        ctx.prec = 3
        result = compute_sale_price(*args)
    assert str(result) == vector["sale_price"]
