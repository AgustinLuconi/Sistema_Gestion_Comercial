import { expect, it } from "vitest"

import { apiErrorCode, apiErrorMessage } from "./errors"

// Códigos de error estables del backend (core, identity, catalog, parties, inventory).
const CODES = [
  "category_in_use", "category_name_taken", "category_not_found",
  "customer_document_taken", "customer_not_found", "cuit_required_for_iva_condition",
  "document_incomplete", "filter_not_allowed", "sort_not_allowed", "initial_not_allowed",
  "insufficient_stock", "invalid_cuit", "invalid_dni", "invalid_quantity", "invalid_stock_range",
  "product_not_available", "product_not_found", "reason_required", "sale_price_out_of_range",
  "sku_taken", "stock_out_of_range", "supplier_in_use", "supplier_not_found",
  "supplier_tax_id_taken", "tenant_suspended", "membership_disabled", "forbidden",
  "not_authenticated", "invalid_token", "invalid_credentials", "csrf_header_required",
]

const generic = apiErrorMessage(undefined)

it("hay un mensaje genérico no vacío", () => {
  expect(generic.length).toBeGreaterThan(0)
})

it.each(CODES)("%s tiene mensaje propio", (code) => {
  const message = apiErrorMessage(code)
  expect(message).not.toBe(generic)
  expect(message.length).toBeGreaterThan(0)
})

it("desconocido o vacío da el genérico", () => {
  expect(apiErrorMessage("no_existe")).toBe(generic)
  expect(apiErrorMessage("")).toBe(generic)
})

it("apiErrorCode extrae solo un detail de texto", () => {
  expect(apiErrorCode({ detail: "invalid_cuit" })).toBe("invalid_cuit")
  expect(apiErrorCode({ detail: [{ msg: "x" }] })).toBeUndefined()
  expect(apiErrorCode(undefined)).toBeUndefined()
  expect(apiErrorCode("texto")).toBeUndefined()
})
