import type { RecordedCall } from "./fetch-mock"

/** Datos y ayudas compartidos por las pruebas de la pantalla de productos y de sus diálogos. */

export const CAT1 = "10000000-0000-0000-0000-000000000001"
export const CAT2 = "10000000-0000-0000-0000-000000000002"
export const SUP1 = "20000000-0000-0000-0000-000000000001"
export const SUP2 = "20000000-0000-0000-0000-000000000002"
export const ID1 = "00000000-0000-0000-0000-000000000001"

export const productId = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`

export const category = (id: string, name: string) => ({
  id,
  name,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
})

export const supplier = (id: string, name: string) => ({
  id,
  name,
  contact_name: null,
  email: null,
  phone: null,
  address: null,
  tax_id: null,
  category: null,
  payment_terms: null,
  notes: null,
  status: "active",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
})

export const product = (n: number, extra: Record<string, unknown> = {}) => ({
  id: productId(n),
  name: `Producto ${n}`,
  sku: `SKU-${n}`,
  description: `Descripción ${n}`,
  category_id: CAT1,
  supplier_id: SUP1,
  cost: "100.0000",
  markup_pct: "35.0000",
  iva_pct: "21.0000",
  ganancias_pct: "0.0000",
  iibb_pct: "0.0000",
  otros_pct: "0.0000",
  sale_price: "163.3500",
  min_stock: "5.000",
  max_stock: "50.000",
  stock_quantity: "15.000",
  status: "active",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  ...extra,
})

export const page = (items: unknown[], total = items.length, pageNumber = 1, pageSize = 20) => ({
  items,
  total,
  page: pageNumber,
  page_size: pageSize,
})

export const movement = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `30000000-0000-0000-0000-${String(n).padStart(12, "0")}`,
  product_id: ID1,
  kind: "adjustment_in",
  quantity: "5.000",
  balance_after: "20.000",
  reason: `Motivo ${n}`,
  reference_type: null,
  reference_id: null,
  created_by: "00000000-0000-0000-0000-0000000000aa",
  created_at: "2026-03-10T15:30:00Z",
  ...extra,
})

export const PRODUCTS = "GET /api/v1/products"
export const CATEGORIES = "GET /api/v1/categories"
export const SUPPLIERS = "GET /api/v1/suppliers"

/** Rutas de apoyo que toda prueba de la pantalla necesita (categorías y proveedores del selector). */
export const lookupRoutes = {
  [CATEGORIES]: page([category(CAT1, "Computadoras"), category(CAT2, "Periféricos")], 2, 1, 200),
  [SUPPLIERS]: page([supplier(SUP1, "Dell Technologies"), supplier(SUP2, "Logitech")], 2, 1, 200),
}

export const callsTo = (calls: RecordedCall[], method: string, path: string) =>
  calls.filter((c) => c.method === method && c.path === path)
export const productListCalls = (calls: RecordedCall[]) => callsTo(calls, "GET", "/api/v1/products")
export const query = (call: RecordedCall) => new URLSearchParams(call.search)
export const last = <T,>(items: T[]) => items[items.length - 1]
