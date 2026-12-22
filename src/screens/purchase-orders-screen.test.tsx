// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, it, vi } from "vitest"

import { mockFetch, type RecordedCall } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"

import { PurchaseOrdersScreen } from "./purchase-orders-screen"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const ORDER_ID = "00000000-0000-0000-0000-0000000000e1"
const SUPPLIER_ID = "00000000-0000-0000-0000-0000000000f1"
const PRODUCT_A = "00000000-0000-0000-0000-0000000000a1"
const PRODUCT_B = "00000000-0000-0000-0000-0000000000a2"
const ITEM_A = "00000000-0000-0000-0000-0000000000c1"
const ITEM_B = "00000000-0000-0000-0000-0000000000c2"

const summary = {
  id: ORDER_ID,
  number: 7,
  supplier_id: SUPPLIER_ID,
  supplier_name: "Distribuidora Sur",
  status: "sent",
  currency: "USD",
  exchange_rate: "1000.0000",
  expected_date: "2027-01-10",
  total: "45.00",
  total_ars: "45000.00",
  created_at: "2026-12-22T12:00:00Z",
  sent_at: "2026-12-22T12:05:00Z",
  cancelled_at: null,
}

const order = {
  ...summary,
  notes: null,
  cancel_reason: null,
  created_by: "00000000-0000-0000-0000-000000000002",
  updated_at: "2026-12-22T12:05:00Z",
  items: [
    {
      id: ITEM_A,
      position: 0,
      product_id: PRODUCT_A,
      product_name: "Gaseosa 2L",
      product_sku: "GAS-2L",
      quantity: "10.000",
      unit_cost: "1.5000",
      line_total: "15.00",
      received_quantity: "4.000",
      pending_quantity: "6.000",
    },
    {
      id: ITEM_B,
      position: 1,
      product_id: PRODUCT_B,
      product_name: "Agua 1L",
      product_sku: "AGU-1L",
      quantity: "30.000",
      unit_cost: "1.0000",
      line_total: "30.00",
      received_quantity: "0.000",
      pending_quantity: "30.000",
    },
  ],
  receipts: [],
}

// Una orden tiene un campo `status`: como respuesta del mock va dentro de `{ body }` (si no, se toma como código HTTP).
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, page_size: 50 })

it("recibe lo que llegó y actualiza el costo solo del producto marcado", async () => {
  const { calls } = mockFetch({
    "GET /api/v1/purchase-orders": page([summary]),
    [`GET /api/v1/purchase-orders/${ORDER_ID}`]: { body: order },
    [`POST /api/v1/purchase-orders/${ORDER_ID}/receipts`]: { status: 201, body: order },
  })
  const user = userEvent.setup()
  renderWithProviders(<PurchaseOrdersScreen />)

  await user.click(await screen.findByRole("button", { name: "Orden N.º 7 de Distribuidora Sur" }))
  const detail = await screen.findByRole("dialog")
  expect(await within(detail).findByText("US$45,00", { exact: false })).toBeTruthy()
  await user.click(within(detail).getByRole("button", { name: "Recibir" }))

  const dialog = await screen.findByRole("dialog", { name: "Recibir orden N.º 7" })
  // Por defecto propone todo lo pendiente.
  expect((within(dialog).getByLabelText("Recibido de Gaseosa 2L") as HTMLInputElement).value).toBe("6")
  await user.clear(within(dialog).getByLabelText("Recibido de Agua 1L"))
  await user.type(within(dialog).getByLabelText("Recibido de Agua 1L"), "12")
  // El costo nuevo se muestra en pesos (1,5 dólares × 1000).
  await user.click(within(dialog).getByLabelText("Actualizar el costo a $1.500,00"))
  await user.click(within(dialog).getByRole("button", { name: "Registrar recepción" }))

  await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true))
  const post = calls.find((c) => c.method === "POST") as RecordedCall
  expect(post.body).toEqual({
    lines: [
      { item_id: ITEM_A, quantity: "6.000", update_cost: true },
      { item_id: ITEM_B, quantity: "12.000", update_cost: false },
    ],
    notes: null,
  })
})

it("no deja recibir más de lo que falta", async () => {
  const { calls } = mockFetch({
    "GET /api/v1/purchase-orders": page([summary]),
    [`GET /api/v1/purchase-orders/${ORDER_ID}`]: { body: order },
  })
  const user = userEvent.setup()
  renderWithProviders(<PurchaseOrdersScreen />)

  await user.click(await screen.findByRole("button", { name: "Orden N.º 7 de Distribuidora Sur" }))
  await user.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Recibir" }))
  const dialog = await screen.findByRole("dialog", { name: "Recibir orden N.º 7" })
  await user.clear(within(dialog).getByLabelText("Recibido de Gaseosa 2L"))
  await user.type(within(dialog).getByLabelText("Recibido de Gaseosa 2L"), "7")
  await user.click(within(dialog).getByRole("button", { name: "Registrar recepción" }))
  expect((await within(dialog).findByRole("alert")).textContent).toBe("De Gaseosa 2L faltan 6.")
  expect(calls.some((c) => c.method === "POST")).toBe(false)
})

it("arma un borrador con proveedor, producto, cantidad y costo", async () => {
  const draft = { ...order, status: "draft", currency: "ARS", exchange_rate: "1.0000", sent_at: null }
  const { calls } = mockFetch({
    "GET /api/v1/purchase-orders": page([]),
    "GET /api/v1/suppliers": page([{ id: SUPPLIER_ID, name: "Distribuidora Sur" }]),
    "GET /api/v1/products": page([
      { id: PRODUCT_A, name: "Gaseosa 2L", sku: "GAS-2L", cost: "100.0000", sale_price: "168.0750" },
    ]),
    "POST /api/v1/purchase-orders": { status: 201, body: draft },
    [`GET /api/v1/purchase-orders/${ORDER_ID}`]: { body: draft },
  })
  const user = userEvent.setup()
  renderWithProviders(<PurchaseOrdersScreen />)

  expect(await screen.findByText("Todavía no hay órdenes.")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Nueva orden" }))
  const dialog = await screen.findByRole("dialog", { name: "Nueva orden de compra" })
  await user.click(within(dialog).getByRole("button", { name: "Guardar borrador" }))
  expect((await within(dialog).findByRole("alert")).textContent).toBe("Elegí el proveedor.")

  await within(dialog).findByRole("option", { name: "Distribuidora Sur" })
  await user.selectOptions(within(dialog).getByLabelText("Proveedor *"), SUPPLIER_ID)
  await user.type(within(dialog).getByLabelText("Agregar producto"), "gase")
  await user.click(await within(dialog).findByRole("button", { name: /Gaseosa 2L/ }))
  // Propone el costo actual del producto.
  expect((within(dialog).getByLabelText("Costo de Gaseosa 2L") as HTMLInputElement).value).toBe("100")
  await user.clear(within(dialog).getByLabelText("Cantidad de Gaseosa 2L"))
  await user.type(within(dialog).getByLabelText("Cantidad de Gaseosa 2L"), "24")
  await user.click(within(dialog).getByRole("button", { name: "Guardar borrador" }))

  await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true))
  const post = calls.find((c) => c.method === "POST") as RecordedCall
  expect(post.body).toEqual({
    supplier_id: SUPPLIER_ID,
    currency: "ARS",
    exchange_rate: null,
    expected_date: null,
    notes: null,
    items: [{ product_id: PRODUCT_A, quantity: "24.000", unit_cost: "100.0000" }],
  })
})
