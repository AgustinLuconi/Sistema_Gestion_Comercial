import Decimal from "decimal.js"

import { apiErrorMessage } from "@/api/errors"
import type { components } from "@/api/schema"
import { computeSalePrice } from "@/lib/pricing"
import { MONEY_SHAPE, PERCENT_SHAPE, QUANTITY_SHAPE, type Product } from "./product-options"

/** El cuerpo del alta con todo normalizado a texto decimal (el esquema generado admite también números). */
type ProductCreate = Omit<
  components["schemas"]["ProductCreate"],
  "cost" | PercentField | "min_stock" | "max_stock" | "initial_stock"
> & {
  cost: string
  markup_pct: string
  iva_pct: string
  ganancias_pct: string
  iibb_pct: string
  otros_pct: string
  min_stock: string | null
  max_stock: string | null
  initial_stock: string
}
type ProductUpdate = components["schemas"]["ProductUpdate"]

export type FormData = {
  name: string
  sku: string
  description: string
  category_id: string
  supplier_id: string
  cost: string
  markup_pct: string
  iva_pct: string
  ganancias_pct: string
  iibb_pct: string
  otros_pct: string
  min_stock: string
  max_stock: string
  status: "active" | "inactive"
  /** Solo en el alta. */
  initial_stock: string
}

export type FieldErrors = Partial<
  Record<"name" | "sku" | "category_id" | "cost" | PercentField | "min_stock" | "max_stock" | "initial_stock", string>
>

export const PERCENT_FIELDS = ["markup_pct", "iva_pct", "ganancias_pct", "iibb_pct", "otros_pct"] as const
export type PercentField = (typeof PERCENT_FIELDS)[number]

// Valores por defecto del modal anterior: IVA 21 % y margen 35 %.
export const EMPTY: FormData = {
  name: "", sku: "", description: "", category_id: "", supplier_id: "", cost: "",
  markup_pct: "35", iva_pct: "21", ganancias_pct: "0", iibb_pct: "0", otros_pct: "0",
  min_stock: "", max_stock: "", status: "active", initial_stock: "",
}

export function toForm(product: Product | null): FormData {
  if (!product) return EMPTY
  return {
    name: product.name,
    sku: product.sku,
    description: product.description ?? "",
    category_id: product.category_id,
    supplier_id: product.supplier_id ?? "",
    cost: product.cost,
    markup_pct: product.markup_pct,
    iva_pct: product.iva_pct,
    ganancias_pct: product.ganancias_pct,
    iibb_pct: product.iibb_pct,
    otros_pct: product.otros_pct,
    min_stock: product.min_stock ?? "",
    max_stock: product.max_stock ?? "",
    status: product.status,
    initial_stock: "",
  }
}

/** Texto recortado; vacío es `null` (la API trata el vacío como "sin valor"). */
const orNull = (value: string): string | null => value.trim() || null
const fixed = (value: string, places: number) => new Decimal(value.trim()).toFixed(places)
const fixedOrNull = (value: string, places: number): string | null =>
  value.trim() === "" ? null : fixed(value, places)

const quantityOk = (value: string) => QUANTITY_SHAPE.test(value.trim())

/** Validación previa de lo simple (formas y obligatorios); rangos y unicidad quedan al backend. */
export function validate(form: FormData, isCreate: boolean): FieldErrors {
  const errors: FieldErrors = {}
  if (!form.name.trim()) errors.name = "Ingresá el nombre del producto."
  if (!form.sku.trim()) errors.sku = "Ingresá el SKU."
  if (!form.category_id) errors.category_id = "Elegí una categoría."
  if (!MONEY_SHAPE.test(form.cost.trim())) errors.cost = "Ingresá un costo válido, con hasta 4 decimales."
  for (const field of PERCENT_FIELDS) {
    if (!PERCENT_SHAPE.test(form[field].trim())) {
      errors[field] = "Ingresá un porcentaje válido, de 0 a 999,9999."
    }
  }
  const quantityMessage = "Ingresá una cantidad válida, con hasta 3 decimales."
  if (form.min_stock.trim() && !quantityOk(form.min_stock)) errors.min_stock = quantityMessage
  if (form.max_stock.trim() && !quantityOk(form.max_stock)) errors.max_stock = quantityMessage
  if (isCreate && form.initial_stock.trim() && !quantityOk(form.initial_stock)) {
    errors.initial_stock = quantityMessage
  }
  if (
    !errors.min_stock &&
    !errors.max_stock &&
    form.min_stock.trim() &&
    form.max_stock.trim() &&
    new Decimal(form.min_stock.trim()).gt(form.max_stock.trim())
  ) {
    errors.min_stock = apiErrorMessage("invalid_stock_range")
  }
  return errors
}

/**
 * Vista previa del precio de venta con la misma fórmula del backend (`computeSalePrice`, texto decimal).
 * `null` si algún campo del precio es inválido: `computeSalePrice` devuelve "0.0000" también en ese caso y
 * no debe presentarse como un precio real.
 */
export function previewPrice(form: FormData): string | null {
  if (!MONEY_SHAPE.test(form.cost.trim())) return null
  if (!PERCENT_FIELDS.every((field) => PERCENT_SHAPE.test(form[field].trim()))) return null
  return computeSalePrice({
    cost: form.cost.trim(),
    markupPct: form.markup_pct.trim(),
    ivaPct: form.iva_pct.trim(),
    gananciasPct: form.ganancias_pct.trim(),
    iibbPct: form.iibb_pct.trim(),
    otrosPct: form.otros_pct.trim(),
  })
}

export function buildCreate(form: FormData): ProductCreate {
  return {
    name: form.name.trim(),
    sku: form.sku.trim(),
    description: orNull(form.description),
    category_id: form.category_id,
    supplier_id: orNull(form.supplier_id),
    cost: fixed(form.cost, 4),
    markup_pct: fixed(form.markup_pct, 4),
    iva_pct: fixed(form.iva_pct, 4),
    ganancias_pct: fixed(form.ganancias_pct, 4),
    iibb_pct: fixed(form.iibb_pct, 4),
    otros_pct: fixed(form.otros_pct, 4),
    min_stock: fixedOrNull(form.min_stock, 3),
    max_stock: fixedOrNull(form.max_stock, 3),
    status: form.status,
    // En blanco es 0: el servidor solo registra el movimiento inicial si el stock inicial es mayor que cero.
    initial_stock: fixed(form.initial_stock.trim() || "0", 3),
  }
}

const sameDecimal = (a: string | null, b: string | null) =>
  a === null || b === null ? a === b : new Decimal(a).eq(b)

/** Solo los campos cuyo valor normalizado difiere del producto original (lo opcional vaciado va como `null`). */
export function buildChanges(product: Product, form: FormData): ProductUpdate {
  const next = buildCreate(form)
  const changes: ProductUpdate = {}
  if (next.name !== product.name) changes.name = next.name
  if (next.sku !== product.sku) changes.sku = next.sku
  if (next.description !== product.description) changes.description = next.description
  if (next.category_id !== product.category_id) changes.category_id = next.category_id
  if (next.supplier_id !== product.supplier_id) changes.supplier_id = next.supplier_id
  if (next.status !== product.status) changes.status = next.status
  if (!sameDecimal(next.cost, product.cost)) changes.cost = next.cost
  for (const field of PERCENT_FIELDS) {
    if (!sameDecimal(next[field], product[field])) changes[field] = next[field]
  }
  if (!sameDecimal(next.min_stock, product.min_stock)) changes.min_stock = next.min_stock
  if (!sameDecimal(next.max_stock, product.max_stock)) changes.max_stock = next.max_stock
  return changes
}

// Mismo modo de redondeo que `pricing.ts` (ROUND_HALF_UP), con precisión de sobra y sin tocar la global.
const D = Decimal.clone({ precision: 50, rounding: Decimal.ROUND_HALF_UP })

export type PriceBreakdown = {
  /** Precio de venta estimado, 4 decimales. */
  price: string
  /** precio − costo, 4 decimales. */
  profit: string
  /** ganancia / precio × 100, 2 decimales; `null` si el precio es 0. */
  margin: string | null
  /** IVA + Ganancias + IIBB + Otros, 2 decimales. */
  totalTaxes: string
}

/** Cifras de la vista previa (sin `Number`); `null` con la misma condición que `previewPrice` (entrada inválida). */
export function previewBreakdown(form: FormData): PriceBreakdown | null {
  const price = previewPrice(form)
  if (price === null) return null
  const p = new D(price)
  const profit = p.minus(new D(form.cost.trim()))
  const taxes = [form.iva_pct, form.ganancias_pct, form.iibb_pct, form.otros_pct].reduce(
    (sum, v) => sum.plus(new D(v.trim())),
    new D(0),
  )
  return {
    price,
    profit: profit.toFixed(4),
    margin: p.isZero() ? null : profit.div(p).times(100).toFixed(2),
    totalTaxes: taxes.toFixed(2),
  }
}
