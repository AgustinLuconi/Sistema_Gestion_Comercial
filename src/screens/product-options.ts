import type { QueryClient } from "@tanstack/react-query"
import Decimal from "decimal.js"

import type { components } from "@/api/schema"

export type Product = components["schemas"]["ProductFull"]
export type StockLevel = components["schemas"]["StockLevel"]
export type MovementKind = components["schemas"]["MovementKind"]

export const STOCK_LEVEL_OPTIONS: { value: StockLevel; label: string }[] = [
  { value: "en_stock", label: "En stock" },
  { value: "bajo", label: "Stock bajo" },
  { value: "sin_stock", label: "Sin stock" },
]

export const MOVEMENT_LABELS: Record<MovementKind, string> = {
  initial: "Stock inicial",
  adjustment_in: "Ajuste de entrada",
  adjustment_out: "Ajuste de salida",
  sale: "Venta",
  sale_void: "Anulación de venta",
  purchase_receipt: "Recepción de compra",
}

/** Nivel de stock de un producto, con la misma regla que el servidor (`StockLevel` del backend). */
export function stockLevelOf(product: Pick<Product, "stock_quantity" | "min_stock">): StockLevel {
  const quantity = new Decimal(product.stock_quantity)
  if (quantity.isZero()) return "sin_stock"
  if (product.min_stock !== null && quantity.lte(product.min_stock)) return "bajo"
  return "en_stock"
}

// Límites de la API (NUMERIC(14,4), NUMERIC(7,4) con tope 999.9999, NUMERIC(14,3)); el backend es quien manda.
export const MONEY_SHAPE = /^\d{1,10}(\.\d{1,4})?$/
export const PERCENT_SHAPE = /^\d{1,3}(\.\d{1,4})?$/
export const QUANTITY_SHAPE = /^\d{1,11}(\.\d{1,3})?$/

// Longitudes máximas de la API (catalog/models.py, inventory/models.py).
export const MAX = { name: 200, sku: 64, description: 2000, category: 100, reason: 500 } as const

/** Un producto se muestra en la lista, el detalle y los saldos: todo se refresca tras cualquier cambio. */
export function invalidateProducts(queryClient: QueryClient): Promise<void> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/products"] }),
    queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/products/{product_id}"] }),
    queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/products/{product_id}/stock-movements"] }),
  ]).then(() => undefined)
}
