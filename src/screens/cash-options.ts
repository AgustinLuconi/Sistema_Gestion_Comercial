import type { QueryClient } from "@tanstack/react-query"
import Decimal from "decimal.js"

import type { components } from "@/api/schema"
import { formatBusinessDateTime } from "@/lib/format"
import { formatMoneyText, formatQuantityText } from "@/lib/decimal-format"

export type CashSession = components["schemas"]["CashSessionOut"]
export type CashMovement = components["schemas"]["CashMovementOut"]
export type Sale = components["schemas"]["SaleOut"]
export type SaleSummary = components["schemas"]["SaleSummary"]
export type PaymentMethod = components["schemas"]["PaymentMethod"]
/** Lo que la caja necesita de un producto (la vista restringida del cajero también lo trae). */
export type SellableProduct = Pick<
  components["schemas"]["ProductRestricted"],
  "id" | "name" | "sku" | "sale_price" | "stock_quantity"
>

export const PAYMENT_METHODS: PaymentMethod[] = ["cash", "transfer", "card"]

export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cash: "Efectivo",
  transfer: "Transferencia",
  card: "Tarjeta",
}

/** Importe en pesos como lo acepta la API: hasta 10 enteros y 2 decimales. */
export const AMOUNT_SHAPE = /^\d{1,12}(\.\d{1,2})?$/
export const MAX_NOTE = 500

export type CartLine = { product: SellableProduct; quantity: string }

/** Total de una línea como lo calcula el servidor: cantidad × precio, redondeado a centavos (mitad hacia arriba). */
export function lineTotal(quantity: string, unitPrice: string): Decimal {
  let qty: Decimal
  try {
    qty = new Decimal(quantity)
  } catch {
    return new Decimal(0)
  }
  if (!qty.isFinite() || qty.lte(0)) return new Decimal(0)
  return qty.times(unitPrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
}

export function cartTotal(lines: CartLine[]): Decimal {
  return lines.reduce((sum, line) => sum.plus(lineTotal(line.quantity, line.product.sale_price)), new Decimal(0))
}

/** Convierte lo que escribió la persona ("1.500,50" o "1500.5") en el texto que espera la API, o `null`. */
export function parseAmount(raw: string): string | null {
  const text = raw.trim().replace(/\s/g, "")
  if (!text) return null
  // "1.500,50" y "1.500" usan el punto como separador de miles; "1500.5" lo usa como decimal.
  const normalized = text.includes(",")
    ? text.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(\.\d{3})+$/.test(text)
      ? text.replace(/\./g, "")
      : text
  if (!AMOUNT_SHAPE.test(normalized)) return null
  return new Decimal(normalized).toFixed(2)
}

/** Caja, ventas y movimientos se muestran en varias partes de la pantalla: todo se refresca junto. */
export function invalidateCash(queryClient: QueryClient): Promise<void> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/cash-sessions/current"] }),
    queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/cash-sessions/{session_id}/movements"] }),
    queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/sales"] }),
    queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/sales/{sale_id}"] }),
    queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/products"] }),
  ]).then(() => undefined)
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/** HTML del ticket interno (no fiscal) para imprimir en una ventana aparte. */
export function ticketHtml(sale: Sale, tenantName: string): string {
  const rows = sale.items
    .map(
      (item) =>
        `<tr><td>${escapeHtml(formatQuantityText(item.quantity))} × ${escapeHtml(item.product_name)}<br>` +
        `<small>${escapeHtml(item.product_sku)} · ${escapeHtml(formatMoneyText(item.unit_price))} c/u</small></td>` +
        `<td class="r">${escapeHtml(formatMoneyText(item.line_total))}</td></tr>`,
    )
    .join("")
  const payments = sale.payments
    .map(
      (p) =>
        `<tr><td>${escapeHtml(PAYMENT_LABELS[p.method])}</td><td class="r">${escapeHtml(formatMoneyText(p.amount))}</td></tr>`,
    )
    .join("")
  const voided = sale.status === "voided" ? `<p class="c"><strong>ANULADA</strong></p>` : ""
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Ticket ${sale.number}</title>
<style>
body{font-family:ui-monospace,monospace;font-size:12px;width:72mm;margin:0 auto;padding:8px}
table{width:100%;border-collapse:collapse}td{padding:2px 0;vertical-align:top}.r{text-align:right}
.c{text-align:center}hr{border:0;border-top:1px dashed #000;margin:6px 0}small{color:#444}
</style></head><body>
<p class="c"><strong>${escapeHtml(tenantName)}</strong></p>
<p class="c">Ticket N.º ${sale.number}<br>${escapeHtml(formatBusinessDateTime(sale.created_at))}</p>
${voided}<hr><table>${rows}</table><hr>
<table><tr><td><strong>TOTAL</strong></td><td class="r"><strong>${escapeHtml(formatMoneyText(sale.total))}</strong></td></tr>${payments}</table>
<hr><p class="c">Comprobante no válido como factura</p>
</body></html>`
}

/** Abre el ticket en una ventana nueva y lanza la impresión del navegador. Devuelve `false` si el navegador la bloqueó. */
export function printTicket(sale: Sale, tenantName: string): boolean {
  const win = window.open("", "_blank", "width=420,height=640")
  if (!win) return false
  win.document.open()
  win.document.write(ticketHtml(sale, tenantName))
  win.document.close()
  win.focus()
  win.print()
  return true
}
