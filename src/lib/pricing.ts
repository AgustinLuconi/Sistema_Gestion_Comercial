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

// Literal decimal (espacios alrededor, signo, `5.`, `.5`, exponente); sin 0x/0b/0o, comas, `_` ni letras.
const DECIMAL_LITERAL = /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/

// Mismos límites que `Money` y `Percentage` del backend (NUMERIC(14,4) y NUMERIC(7,4), tope 999.9999).
type Limits = { intDigits: number; places: number; max?: Decimal }
const UNBOUNDED: Limits = { intDigits: Infinity, places: Infinity }
const MONEY: Limits = { intDigits: 10, places: 4 }
const PERCENTAGE: Limits = { intDigits: 3, places: 4, max: new D("999.9999") }

// Tope holgado del texto de entrada (un valor válido del backend cabe en ~20 caracteres, más ceros a la
// izquierda y espacios): evita regex y análisis sobre cadenas enormes pegadas en el campo.
const MAX_INPUT_LENGTH = 100

/** Sintaxis inválida, negativo, no finito o fuera de los límites del backend → `null`. */
function parse(value: string, limits: Limits): Decimal | null {
  if (value.length > MAX_INPUT_LENGTH || !DECIMAL_LITERAL.test(value)) return null
  const d = new D(value.trim())
  if (!d.isFinite() || d.lt(0)) return null
  // Solo magnitudes (`d.e`, `decimalPlaces()`): nunca se materializa una cadena proporcional al exponente.
  if (d.decimalPlaces() > limits.places) return null
  if (d.e + 1 > limits.intDigits) return null // d.e < 0 (valor < 1) → 0 o menos dígitos enteros: pasa
  if (limits.max && d.gt(limits.max)) return null
  return d.isZero() ? new D(0) : d
}

/**
 * precio = (costo + costo × (IVA + Ganancias + IIBB + Otros) / 100) × (1 + markup / 100),
 * con un solo redondeo ROUND_HALF_UP a 4 decimales (igual que `compute_sale_price` del backend).
 * Criterio: cualquier campo con sintaxis inválida, negativo, no finito o fuera de los límites del backend devuelve "0.0000".
 */
export function computeSalePrice(input: PriceInput): string {
  return calculate(input, false)
}

/** Solo la fórmula, sin los límites de campo del API: la usan los vectores compartidos (que incluyen porcentajes de 1000). */
export function computeSalePriceUnbounded(input: PriceInput): string {
  return calculate(input, true)
}

function calculate(input: PriceInput, unbounded: boolean): string {
  const cost = parse(input.cost, unbounded ? UNBOUNDED : MONEY)
  const markup = parse(input.markupPct, unbounded ? UNBOUNDED : PERCENTAGE)
  const iva = parse(input.ivaPct, unbounded ? UNBOUNDED : PERCENTAGE)
  const ganancias = parse(input.gananciasPct, unbounded ? UNBOUNDED : PERCENTAGE)
  const iibb = parse(input.iibbPct, unbounded ? UNBOUNDED : PERCENTAGE)
  const otros = parse(input.otrosPct, unbounded ? UNBOUNDED : PERCENTAGE)
  if (!cost || !markup || !iva || !ganancias || !iibb || !otros) return ZERO_PRICE

  const taxes = iva.plus(ganancias).plus(iibb).plus(otros)
  const price = cost.plus(cost.times(taxes).div(HUNDRED)).times(ONE.plus(markup.div(HUNDRED)))
  return price.toFixed(4, Decimal.ROUND_HALF_UP)
}
