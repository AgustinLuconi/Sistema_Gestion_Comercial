"""Validación de documentos de identidad argentinos: CUIT/CUIL y DNI.

Funciones puras, sin acceso a la base. Los guiones se aceptan en la entrada y se quitan con
`digits_only` antes de guardar; cualquier otro carácter (letras, puntos, espacios, dígitos de
otros alfabetos) hace inválido el documento.
"""

import re

_DIGITS = re.compile(r"[0-9]+")
_CUIT_WEIGHTS = (5, 4, 3, 2, 7, 6, 5, 4, 3, 2)


def digits_only(value: str) -> str:
    """Quita los guiones (`20-12345678-6` -> `20123456786`). No valida nada."""
    return value.replace("-", "")


def is_valid_cuit(value: str) -> bool:
    """CUIT/CUIL: 11 dígitos con dígito verificador módulo 11 (pesos 5,4,3,2,7,6,5,4,3,2).

    `11 - (suma % 11)`: 11 se escribe 0 y 10 no existe (el documento es inválido).
    """
    digits = digits_only(value)
    if len(digits) != 11 or not _DIGITS.fullmatch(digits):
        return False
    total = sum(int(d) * w for d, w in zip(digits[:10], _CUIT_WEIGHTS, strict=True))
    check = 11 - total % 11
    if check == 10:
        return False
    return int(digits[10]) == (0 if check == 11 else check)


def is_valid_dni(value: str) -> bool:
    """DNI: 7 u 8 dígitos."""
    digits = digits_only(value)
    return len(digits) in (7, 8) and _DIGITS.fullmatch(digits) is not None
