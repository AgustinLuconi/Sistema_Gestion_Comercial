// @vitest-environment jsdom
import { cleanup, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, it, vi } from "vitest"

import { mockFetch, type RecordedCall } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"

import { CashRegisterScreen } from "./cash-register-screen"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const SESSION_ID = "00000000-0000-0000-0000-0000000000a1"
const PRODUCT_ID = "00000000-0000-0000-0000-0000000000b1"

const session = (extra: Record<string, unknown> = {}) => ({
  id: SESSION_ID,
  user_id: "00000000-0000-0000-0000-000000000002",
  status: "open",
  opening_amount: "1000.00",
  opened_at: "2026-12-21T12:00:00Z",
  closed_at: null,
  counted_amount: null,
  expected_amount: null,
  difference: null,
  closing_notes: null,
  expected_cash: "1000.00",
  sales_count: 0,
  sales_total: "0",
  voided_count: 0,
  payments: [],
  cash_in: "0",
  cash_out: "0",
  ...extra,
})

const product = {
  id: PRODUCT_ID,
  name: "Gaseosa 2L",
  sku: "GAS-2L",
  category_id: "00000000-0000-0000-0000-0000000000c1",
  description: null,
  sale_price: "168.0750",
  stock_quantity: "5.000",
  status: "active",
}

const emptyPage = { items: [], total: 0, page: 1, page_size: 20 }

const sale = {
  id: "00000000-0000-0000-0000-0000000000d1",
  number: 1,
  cash_session_id: SESSION_ID,
  customer_id: null,
  status: "completed",
  total: "336.15",
  created_by: "00000000-0000-0000-0000-000000000002",
  created_at: "2026-12-21T12:05:00Z",
  voided_at: null,
  voided_by: null,
  void_reason: null,
  items: [
    {
      position: 0,
      product_id: PRODUCT_ID,
      product_name: "Gaseosa 2L",
      product_sku: "GAS-2L",
      quantity: "2.000",
      unit_price: "168.0750",
      line_total: "336.15",
    },
  ],
  payments: [{ method: "cash", amount: "336.15" }],
}

it("sin caja abierta pide el efectivo inicial y la abre", async () => {
  let opened = false
  const { calls } = mockFetch({
    "GET /api/v1/cash-sessions/current": () =>
      opened ? { body: session({ opening_amount: "1500.50" }) } : { status: 404, body: { detail: "cash_session_not_found" } },
    "POST /api/v1/cash-sessions": () => {
      opened = true
      return { status: 201, body: session({ opening_amount: "1500.50" }) }
    },
    "GET /api/v1/sales": emptyPage,
  })
  const user = userEvent.setup()
  renderWithProviders(<CashRegisterScreen />)

  expect(await screen.findByText("Tu caja está cerrada")).toBeTruthy()
  await user.type(screen.getByLabelText("Efectivo inicial *"), "1.500,50")
  await user.click(screen.getByRole("button", { name: "Abrir caja" }))

  await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.path === "/api/v1/cash-sessions")).toBe(true))
  const post = calls.find((c) => c.method === "POST" && c.path === "/api/v1/cash-sessions") as RecordedCall
  expect(post.body).toEqual({ opening_amount: "1500.50" })
  expect(await screen.findByRole("button", { name: "Cerrar caja" })).toBeTruthy()
})

it("vende: busca el producto, cobra todo en efectivo y registra la venta", async () => {
  const { calls } = mockFetch({
    "GET /api/v1/cash-sessions/current": { body: session() },
    "GET /api/v1/sales": emptyPage,
    "GET /api/v1/products": { items: [product], total: 1, page: 1, page_size: 8 },
    "POST /api/v1/sales": { status: 201, body: sale },
  })
  const user = userEvent.setup()
  renderWithProviders(<CashRegisterScreen />)

  await user.type(await screen.findByLabelText("Buscar producto"), "gase")
  await user.click(await screen.findByRole("button", { name: /Gaseosa 2L/ }))
  const quantity = screen.getByLabelText("Cantidad de Gaseosa 2L")
  await user.clear(quantity)
  await user.type(quantity, "2")
  expect(screen.getByTestId("sale-total").textContent).toBe("$336,15")

  await user.click(screen.getByRole("button", { name: "Todo en efectivo" }))
  await user.click(screen.getByRole("button", { name: "Cobrar $336,15" }))

  expect(await screen.findByText(/Venta N.º 1 registrada/)).toBeTruthy()
  const post = calls.find((c) => c.method === "POST" && c.path === "/api/v1/sales") as RecordedCall
  expect(post.body).toEqual({
    items: [{ product_id: PRODUCT_ID, quantity: "2.000" }],
    payments: [{ method: "cash", amount: "336.15" }],
  })
})

it("no deja cobrar más de lo que hay en stock ni pagos que no suman el total", async () => {
  const { calls } = mockFetch({
    "GET /api/v1/cash-sessions/current": { body: session() },
    "GET /api/v1/sales": emptyPage,
    "GET /api/v1/products": { items: [product], total: 1, page: 1, page_size: 8 },
  })
  const user = userEvent.setup()
  renderWithProviders(<CashRegisterScreen />)

  await user.type(await screen.findByLabelText("Buscar producto"), "gase")
  await user.click(await screen.findByRole("button", { name: /Gaseosa 2L/ }))
  const quantity = screen.getByLabelText("Cantidad de Gaseosa 2L")
  await user.clear(quantity)
  await user.type(quantity, "6")
  await user.click(screen.getByRole("button", { name: "Todo en efectivo" }))
  await user.click(screen.getByRole("button", { name: /^Cobrar/ }))
  expect((await screen.findByRole("alert")).textContent).toContain("No hay stock suficiente de Gaseosa 2L")

  await user.clear(quantity)
  await user.type(quantity, "1")
  await user.clear(screen.getByLabelText("Efectivo"))
  await user.type(screen.getByLabelText("Efectivo"), "100")
  await user.click(screen.getByRole("button", { name: /^Cobrar/ }))
  expect((await screen.findByRole("alert")).textContent).toContain("Los pagos tienen que sumar $168,08")
  expect(calls.some((c) => c.method === "POST")).toBe(false)
})

it("muestra el error del servidor si otro cajero se llevó el stock", async () => {
  mockFetch({
    "GET /api/v1/cash-sessions/current": { body: session() },
    "GET /api/v1/sales": emptyPage,
    "GET /api/v1/products": { items: [product], total: 1, page: 1, page_size: 8 },
    "POST /api/v1/sales": { status: 409, body: { detail: "insufficient_stock" } },
  })
  const user = userEvent.setup()
  renderWithProviders(<CashRegisterScreen />)

  await user.type(await screen.findByLabelText("Buscar producto"), "gase")
  await user.click(await screen.findByRole("button", { name: /Gaseosa 2L/ }))
  await user.click(screen.getByRole("button", { name: "Todo en tarjeta" }))
  await user.click(screen.getByRole("button", { name: /^Cobrar/ }))
  expect((await screen.findByRole("alert")).textContent).toBe(
    "No hay stock suficiente: el saldo no puede quedar negativo.",
  )

  // Al quitar el producto, el aviso del cobro fallido desaparece.
  await user.click(screen.getByRole("button", { name: "Quitar Gaseosa 2L" }))
  expect(screen.queryByRole("alert")).toBeNull()
})
