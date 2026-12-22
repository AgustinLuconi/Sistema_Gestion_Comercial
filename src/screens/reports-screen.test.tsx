// @vitest-environment jsdom
import { cleanup, screen, within } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

import { mockFetch } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"

import { ReportsScreen } from "./reports-screen"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const period = { date_from: "2026-11-23", date_to: "2026-12-22" }

it("muestra ventas, más vendidos, stock y compras", async () => {
  // El gráfico mide su contenedor; jsdom no trae ResizeObserver.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  const { calls } = mockFetch({
    "GET /api/v1/reports/sales": {
      period,
      sales_count: 2,
      total: "571.46",
      average_ticket: "285.73",
      voided_count: 1,
      voided_total: "16.81",
      payments: [
        { method: "card", amount: "100.00" },
        { method: "cash", amount: "471.46" },
      ],
      by_day: [{ day: "2026-12-22", sales_count: 2, total: "571.46" }],
    },
    "GET /api/v1/reports/top-products": {
      period,
      items: [
        {
          product_id: "00000000-0000-0000-0000-0000000000a1",
          product_name: "Gaseosa 2L",
          product_sku: "GAS-2L",
          quantity: "3.000",
          total: "504.23",
        },
      ],
    },
    "GET /api/v1/reports/inventory": {
      active_products: 3,
      out_of_stock_count: 1,
      low_stock_count: 1,
      value_at_cost: "300.00",
      value_at_sale_price: "504.23",
      alerts: [
        {
          product_id: "00000000-0000-0000-0000-0000000000a2",
          name: "Agua 1L",
          sku: "AGU-1L",
          stock_quantity: "0.000",
          min_stock: null,
        },
        {
          product_id: "00000000-0000-0000-0000-0000000000a3",
          name: "Yerba 1kg",
          sku: "YER-1K",
          stock_quantity: "2.000",
          min_stock: "5.000",
        },
      ],
    },
    "GET /api/v1/reports/purchases": {
      period,
      total_ars: "3500.00",
      suppliers: [
        {
          supplier_id: "00000000-0000-0000-0000-0000000000f1",
          supplier_name: "Norte",
          receipts_count: 1,
          total_ars: "3500.00",
        },
      ],
    },
  })
  renderWithProviders(<ReportsScreen />)

  expect(await screen.findByText("$571,46")).toBeTruthy()
  expect(screen.getByText("$285,73")).toBeTruthy()
  expect(screen.getByText("1 ($16,81)")).toBeTruthy()
  const payments = screen.getByRole("list", { name: "Cobros por medio de pago" })
  expect(within(payments).getByText("Tarjeta")).toBeTruthy()
  expect(within(payments).getByText("$471,46")).toBeTruthy()

  const top = await screen.findByRole("list", { name: "Productos más vendidos" })
  expect(within(top).getByText("3 · $504,23")).toBeTruthy()

  const alerts = await screen.findByRole("list", { name: "Productos para reponer" })
  expect(within(alerts).getByText("Sin stock")).toBeTruthy()
  expect(within(alerts).getByText("2 de 5")).toBeTruthy()

  const purchases = await screen.findByRole("list", { name: "Compras por proveedor" })
  expect(within(purchases).getByText("Norte")).toBeTruthy()

  const salesCall = calls.find((c) => c.path === "/api/v1/reports/sales")
  expect(salesCall?.search).toMatch(/date_from=\d{4}-\d{2}-\d{2}&date_to=\d{4}-\d{2}-\d{2}/)
})
