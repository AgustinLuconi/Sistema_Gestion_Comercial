import { expect, it } from "vitest"

import { apiErrorCode, apiErrorMessage } from "./errors"

// Códigos de error estables del backend (core, identity, catalog, parties, inventory, sales, purchasing, reports).
const CODES = [
  "category_in_use", "category_name_taken", "category_not_found",
  "customer_document_taken", "customer_not_found", "cuit_required_for_iva_condition",
  "document_incomplete", "filter_not_allowed", "sort_not_allowed", "initial_not_allowed",
  "insufficient_stock", "invalid_cuit", "invalid_dni", "invalid_quantity", "invalid_stock_range",
  "product_not_available", "product_not_found", "reason_required", "sale_price_out_of_range",
  "sku_taken", "stock_out_of_range", "supplier_in_use", "supplier_not_found",
  "supplier_tax_id_taken", "tenant_suspended", "membership_disabled", "forbidden",
  "not_authenticated", "invalid_token", "invalid_credentials", "csrf_header_required",
  "cash_session_not_found", "cash_session_already_open", "cash_session_closed", "cash_session_required",
  "insufficient_cash", "payments_mismatch", "duplicate_product", "duplicate_payment_method",
  "sale_not_found", "sale_already_voided",
  "purchase_order_not_found", "purchase_order_not_draft", "purchase_order_not_open",
  "purchase_order_not_cancellable", "purchase_order_item_not_found", "quantity_exceeds_pending",
  "duplicate_item", "exchange_rate_required", "exchange_rate_not_allowed", "invalid_cost",
  "invalid_period", "period_too_long",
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
