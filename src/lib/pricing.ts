import Decimal from "decimal.js"

// Constructor clonado: no toca la configuración global de `Decimal`. Precisión de sobra para que
// ninguna operación intermedia redondee (como en el backend); el único redondeo es el final.
const D = Decimal.clone({ precision: 50, rounding: Decimal.ROUND_HALF_UP })

const ZERO_PRICE = "0.0000"
const HUNDRED = new D(100)
const ONE = new D(1)

export type PriceInput = {
  cost: string
  markupPct: string
  ivaPct: string
  gananciasPct: string
  iibbPct: string
  otrosPct: string
}

/** Entrada vacía, no numérica, negativa o no finita (NaN/Infinity) → `null`. */
function parse(value: string): Decimal | null {
  if (value.trim() === "") return null
  try {
    const d = new D(value.trim())
    return d.isFinite() && !d.isNegative() ? d : null
  } catch {
    return null
  }
}

/**
 * precio = (costo + costo × (IVA + Ganancias + IIBB + Otros) / 100) × (1 + markup / 100),
 * con un solo redondeo ROUND_HALF_UP a 4 decimales (igual que `compute_sale_price` del backend).
 * Criterio: cualquier campo vacío, inválido, negativo o no finito devuelve "0.0000".
 */
export function computeSalePrice(input: PriceInput): string {
  const cost = parse(input.cost)
  const markup = parse(input.markupPct)
  const iva = parse(input.ivaPct)
  const ganancias = parse(input.gananciasPct)
  const iibb = parse(input.iibbPct)
  const otros = parse(input.otrosPct)
  if (!cost || !markup || !iva || !ganancias || !iibb || !otros) return ZERO_PRICE

  const taxes = iva.plus(ganancias).plus(iibb).plus(otros)
  const price = cost.plus(cost.times(taxes).div(HUNDRED)).times(ONE.plus(markup.div(HUNDRED)))
  return price.toFixed(4, Decimal.ROUND_HALF_UP)
}
