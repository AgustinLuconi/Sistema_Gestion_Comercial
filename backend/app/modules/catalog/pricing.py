"""Fórmula del precio de venta (función pura, sin dependencias de framework)."""

from decimal import ROUND_HALF_UP, Decimal, Inexact, localcontext

_CENT = Decimal(100)
_ONE = Decimal(1)
_QUANTUM = Decimal("0.0001")
# Con costo <= 14 dígitos y porcentajes <= 7 dígitos, el producto exacto cabe de sobra
# en 50 dígitos: ninguna operación intermedia redondea.
_PRECISION = 50


def compute_sale_price(
    cost: Decimal,
    markup_pct: Decimal,
    iva_pct: Decimal,
    ganancias_pct: Decimal,
    iibb_pct: Decimal,
    otros_pct: Decimal,
) -> Decimal:
    """precio = (costo + costo * (iva + ganancias + iibb + otros) / 100) * (1 + markup / 100).

    Se redondea una sola vez, al final, con ROUND_HALF_UP a 4 decimales.
    """
    values = (cost, markup_pct, iva_pct, ganancias_pct, iibb_pct, otros_pct)
    if any(v < 0 for v in values):
        raise ValueError("los argumentos no pueden ser negativos")

    with localcontext() as ctx:
        ctx.prec = _PRECISION
        # Si alguna operación intermedia tuviera que redondear, falla en vez de degradar.
        ctx.traps[Inexact] = True
        taxes = iva_pct + ganancias_pct + iibb_pct + otros_pct
        exact = (cost + cost * taxes / _CENT) * (_ONE + markup_pct / _CENT)
    return exact.quantize(_QUANTUM, rounding=ROUND_HALF_UP)
