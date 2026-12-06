/**
 * Formatos de la app, siempre en convención argentina (es-AR):
 * miles con punto, decimales con coma, fechas "15 ene 2024".
 * Usar estas funciones en lugar de toLocaleString/toFixed sueltos para que
 * todas las pantallas muestren montos, porcentajes y fechas igual.
 */

const LOCALE = "es-AR"

const integerFormat = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 })
const centsFormat = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

interface CurrencyOptions {
  /** Cantidad fija de decimales. Por defecto: sin decimales si el monto es entero, 2 si tiene centavos. */
  decimals?: 0 | 2
  /** Antepone "+" a los montos positivos (útil para movimientos). */
  signed?: boolean
}

/** $125.000 · $5.666,67 · −$3.500 */
export function formatCurrency(value: number, { decimals, signed = false }: CurrencyOptions = {}): string {
  const n = Number.isFinite(value) ? value : 0
  const abs = Math.abs(n)
  const hasCents = Math.round(abs * 100) % 100 !== 0
  const useCents = decimals === undefined ? hasCents : decimals === 2
  const body = (useCents ? centsFormat : integerFormat).format(useCents ? abs : Math.round(abs))
  const sign = n < 0 ? "−" : signed && n > 0 ? "+" : ""
  return `${sign}$${body}`
}

/** Montos abreviados para ejes de gráficos: $0 · $350k · $1,4M */
export function formatCompactCurrency(value: number): string {
  const abs = Math.abs(value)
  const sign = value < 0 ? "−" : ""
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toLocaleString(LOCALE, { maximumFractionDigits: 1 })}M`
  }
  if (abs >= 1_000) {
    return `${sign}$${(abs / 1_000).toLocaleString(LOCALE, { maximumFractionDigits: 1 })}k`
  }
  return `${sign}$${integerFormat.format(abs)}`
}

/** 1.247 · 3,5 */
export function formatNumber(value: number, maximumFractionDigits = 0): string {
  return (Number.isFinite(value) ? value : 0).toLocaleString(LOCALE, { maximumFractionDigits })
}

/** Recibe el valor ya en porcentaje (22 → "22,0%"). */
export function formatPercent(value: number, decimals = 1): string {
  const n = Number.isFinite(value) ? value : 0
  return `${n.toLocaleString(LOCALE, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}%`
}

/**
 * Convierte "2024-01-15" en una fecha local (sin el corrimiento de zona horaria
 * que produce new Date("2024-01-15")).
 */
function toDate(value: string | Date): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]

/** "15 ene 2024". Devuelve el texto original si no es una fecha. */
export function formatDate(value: string | Date): string {
  const d = toDate(value)
  if (!d) return typeof value === "string" ? value : ""
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/** "15 ene 2024, 14:30" */
export function formatDateTime(value: string | Date): string {
  const d = toDate(value)
  if (!d) return typeof value === "string" ? value : ""
  const time = d.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit", hour12: false })
  return `${formatDate(d)}, ${time}`
}

/** "Sábado, 5 de diciembre" */
export function formatLongDate(value: string | Date = new Date()): string {
  const d = toDate(value)
  if (!d) return ""
  const text = d.toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const BUSINESS_TIME_ZONE = "America/Argentina/Buenos_Aires"
const businessParts = new Intl.DateTimeFormat(LOCALE, {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})

/**
 * "10 mar 2026, 23:30" en la zona del comercio (America/Argentina/Buenos_Aires), sin depender de la zona
 * del navegador. Para marcas de tiempo del servidor (`timestamptz`). Devuelve el texto original si no es una fecha.
 */
export function formatBusinessDateTime(value: string | Date): string {
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return typeof value === "string" ? value : ""
  const parts = Object.fromEntries(businessParts.formatToParts(d).map((p) => [p.type, p.value]))
  return `${Number(parts.day)} ${MONTHS[Number(parts.month) - 1]} ${parts.year}, ${parts.hour}:${parts.minute}`
}
