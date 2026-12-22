import type { QueryClient } from "@tanstack/react-query"
import Decimal from "decimal.js"

import type { components } from "@/api/schema"

export type PurchaseOrder = components["schemas"]["OrderOut"]
export type PurchaseOrderSummary = components["schemas"]["OrderSummary"]
export type OrderStatus = components["schemas"]["OrderStatus"]
export type Currency = components["schemas"]["Currency"]

export const STATUS_LABELS: Record<OrderStatus, string> = {
  draft: "Borrador",
  sent: "Enviada",
  partially_received: "Recibida en parte",
  received: "Recibida",
  cancelled: "Cancelada",
}

export const STATUS_VARIANT: Record<OrderStatus, "default" | "secondary" | "outline" | "destructive"> = {
  draft: "outline",
  sent: "default",
  partially_received: "secondary",
  received: "secondary",
  cancelled: "destructive",
}

export const STATUSES: OrderStatus[] = ["draft", "sent", "partially_received", "received", "cancelled"]
export const MAX_NOTE = 2000
export const MAX_REASON = 500

/**
 * Convierte lo que escribió la persona ("1.500,5", "1500.5" o "1.500") en el texto que espera la API, con hasta
 * `places` decimales, o `null` si no es un número válido y no negativo.
 */
export function parseDecimal(raw: string, places: number): string | null {
  const text = raw.trim().replace(/\s/g, "")
  if (!text) return null
  const normalized = text.includes(",")
    ? text.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(\.\d{3})+$/.test(text)
      ? text.replace(/\./g, "")
      : text
  const shape = new RegExp(`^\\d{1,10}(\\.\\d{1,${places}})?$`)
  if (!shape.test(normalized)) return null
  return new Decimal(normalized).toFixed(places)
}

/** Total de una línea como lo calcula el servidor: cantidad × costo, redondeado a centavos. */
export function orderLineTotal(quantity: string | null, unitCost: string | null): Decimal {
  if (quantity === null || unitCost === null) return new Decimal(0)
  return new Decimal(quantity).times(unitCost).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
}

/** Costo en pesos que quedaría en el producto si se actualiza al recibir: costo × tipo de cambio. */
export function costInPesos(unitCost: string, exchangeRate: string): string {
  return new Decimal(unitCost).times(exchangeRate).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4)
}

/** Órdenes, productos (stock y costo) y reportes cambian juntos al recibir. */
export function invalidatePurchasing(queryClient: QueryClient): Promise<void> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/purchase-orders"] }),
    queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/purchase-orders/{order_id}"] }),
    queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/products"] }),
    queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/reports/inventory"] }),
    queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/reports/purchases"] }),
  ]).then(() => undefined)
}
