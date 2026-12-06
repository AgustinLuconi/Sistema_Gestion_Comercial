import Decimal from "decimal.js"

/**
 * Formatos es-AR para montos y cantidades que llegan como texto decimal del backend ("163.3500", "15.000").
 * Se formatean con `Decimal` (nunca `Number`): el dinero no pasa por coma flotante.
 */

type Options = {
  /** Decimales mínimos que se muestran (los ceros sobrantes de más se recortan). */
  minDecimals?: number
  /** Decimales máximos; el valor se redondea (ROUND_HALF_UP) solo para mostrarlo. */
  maxDecimals?: number
  prefix?: string
  suffix?: string
  /** Antepone "+" a los positivos (movimientos de stock). */
  signed?: boolean
}

function format(value: string, { minDecimals = 0, maxDecimals = 4, prefix = "", suffix = "", signed = false }: Options): string {
  let d: Decimal
  try {
    d = new Decimal(value)
  } catch {
    return value
  }
  if (!d.isFinite()) return value
  const negative = d.isNegative() && !d.isZero()
  const [int, frac = ""] = d.abs().toFixed(maxDecimals, Decimal.ROUND_HALF_UP).split(".")
  let decimals = frac
  while (decimals.length > minDecimals && decimals.endsWith("0")) decimals = decimals.slice(0, -1)
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
  const sign = negative ? "−" : signed && !d.isZero() ? "+" : ""
  return `${sign}${prefix}${grouped}${decimals ? `,${decimals}` : ""}${suffix}`
}

/** "163.3500" → "$163,35"; "10.1234" → "$10,1234". `minDecimals: 4` conserva los cuatro decimales. */
export function formatMoneyText(value: string, minDecimals = 2): string {
  return format(value, { minDecimals, maxDecimals: 4, prefix: "$" })
}

/** "15.000" → "15"; "2.500" → "2,5"; con `signed`: "+5,5" / "−3". */
export function formatQuantityText(value: string, signed = false): string {
  return format(value, { maxDecimals: 3, signed })
}

/** "38.7818" → "38,78%" (siempre 2 decimales). */
export function formatPercentText(value: string): string {
  return format(value, { minDecimals: 2, maxDecimals: 2, suffix: "%" })
}
