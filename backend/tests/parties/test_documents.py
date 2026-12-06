"""Validación de CUIT/CUIL y DNI."""

import pytest

from app.modules.parties.documents import digits_only, is_valid_cuit, is_valid_dni


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("20123456786", True),
        ("20123456785", False),
        ("20-12345678-6", True),
        ("2012345678", False),  # 10 dígitos
        ("201234567866", False),  # 12 dígitos
        ("2012345678a", False),
        ("", False),
        ("２０１２３４５６７８６", False),  # dígitos de ancho completo
        ("20 12345678 6", False),
        # prefijo 2000000001: 11 - (12 % 11) = 10, no hay dígito verificador posible
        *[(f"2000000001{d}", False) for d in range(10)],
    ],
)
def test_cuit(value: str, expected: bool) -> None:
    assert is_valid_cuit(value) is expected


def test_cuit_with_remainder_zero_has_check_digit_zero() -> None:
    # prefijo 2000000006: suma 55, resto 0, dígito 11 -> 0
    assert is_valid_cuit("20000000060") is True
    assert is_valid_cuit("20000000061") is False


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("1234567", True),
        ("12345678", True),
        ("123456", False),
        ("123456789", False),
        ("1234567a", False),
        ("", False),
        ("12.345.678", False),
    ],
)
def test_dni(value: str, expected: bool) -> None:
    assert is_valid_dni(value) is expected


def test_digits_only_removes_hyphens() -> None:
    assert digits_only("20-12345678-6") == "20123456786"
