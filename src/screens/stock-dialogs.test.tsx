// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { mockFetch, type RecordedCall } from "@/test/fetch-mock"
import {
  ID1,
  PRODUCTS,
  callsTo,
  last,
  lookupRoutes,
  movement,
  page,
  product,
  productListCalls,
  query,
} from "@/test/product-fixtures"
import { renderWithProviders } from "@/test/render"

import { ProductsScreen } from "./products-screen"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

type User = ReturnType<typeof userEvent.setup>
const MOVEMENTS = `/api/v1/products/${ID1}/stock-movements`

const openMenu = async (user: User, item: RegExp) => {
  await screen.findByText("Producto 1")
  await user.click(screen.getByRole("button", { name: "Acciones de Producto 1" }))
  await user.click(await screen.findByRole("menuitem", { name: item }))
}

describe("ajuste de stock", () => {
  it("una entrada envía tipo, cantidad como texto y motivo, y actualiza el saldo", async () => {
    let balance = "15.000"
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: () => ({ body: page([product(1, { stock_quantity: balance })]) }),
      [`POST ${MOVEMENTS}`]: () => {
        balance = "20.500"
        return { status: 201, body: movement(1, { quantity: "5.500", balance_after: "20.500" }) }
      },
      [`GET /api/v1/products/${ID1}`]: () => ({ body: product(1, { stock_quantity: balance }) }),
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    await openMenu(user, /Ajustar stock/)
    const dialog = await screen.findByRole("dialog", { name: "Ajustar stock" })
    expect(within(dialog).getByText(/Saldo actual: 15/)).toBeTruthy()
    expect((within(dialog).getByLabelText("Tipo de ajuste") as HTMLSelectElement).value).toBe("adjustment_in")
    await user.type(within(dialog).getByLabelText(/^Cantidad/), "5.5")
    await user.type(within(dialog).getByLabelText(/^Motivo/), "  Conteo físico ")
    await user.click(within(dialog).getByRole("button", { name: "Registrar ajuste" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(callsTo(calls, "POST", MOVEMENTS)[0].body).toEqual({
      kind: "adjustment_in",
      quantity: "5.500",
      reason: "Conteo físico",
    })
    const row = screen.getByText("Producto 1").closest("tr")!
    expect(await within(row).findByText("20,5")).toBeTruthy()
  })

  it("una salida envía adjustment_out", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      [`POST ${MOVEMENTS}`]: { status: 201, body: movement(1, { kind: "adjustment_out", quantity: "-3.000" }) },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    await openMenu(user, /Ajustar stock/)
    const dialog = await screen.findByRole("dialog", { name: "Ajustar stock" })
    await user.selectOptions(within(dialog).getByLabelText("Tipo de ajuste"), "adjustment_out")
    await user.type(within(dialog).getByLabelText(/^Cantidad/), "3")
    await user.type(within(dialog).getByLabelText(/^Motivo/), "Rotura")
    await user.click(within(dialog).getByRole("button", { name: "Registrar ajuste" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(callsTo(calls, "POST", MOVEMENTS)[0].body).toEqual({ kind: "adjustment_out", quantity: "3.000", reason: "Rotura" })
  })

  it("invalida la lista y el detalle tras el ajuste", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      [`POST ${MOVEMENTS}`]: { status: 201, body: movement(1) },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    await openMenu(user, /Ajustar stock/)
    const dialog = await screen.findByRole("dialog", { name: "Ajustar stock" })
    const before = productListCalls(calls).length
    await user.type(within(dialog).getByLabelText(/^Cantidad/), "1")
    await user.type(within(dialog).getByLabelText(/^Motivo/), "x")
    await user.click(within(dialog).getByRole("button", { name: "Registrar ajuste" }))
    await waitFor(() => expect(productListCalls(calls).length).toBeGreaterThan(before))
  })

  it("exige cantidad mayor que cero con hasta 3 decimales y motivo, sin llamar a la API", async () => {
    const { calls } = mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1)]) })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    await openMenu(user, /Ajustar stock/)
    const dialog = await screen.findByRole("dialog", { name: "Ajustar stock" })
    const submit = within(dialog).getByRole("button", { name: "Registrar ajuste" })
    await user.click(submit)
    expect(await within(dialog).findByText("Ingresá una cantidad mayor que cero, con hasta 3 decimales.")).toBeTruthy()
    expect(within(dialog).getByText("Indicá el motivo del ajuste.")).toBeTruthy()
    for (const bad of ["0", "-1", "1.2345", "abc"]) {
      const qty = within(dialog).getByLabelText(/^Cantidad/)
      await user.clear(qty)
      await user.type(qty, bad)
      await user.click(submit)
      expect(within(dialog).getByText("Ingresá una cantidad mayor que cero, con hasta 3 decimales.")).toBeTruthy()
    }
    expect(callsTo(calls, "POST", MOVEMENTS)).toHaveLength(0)
  })

  it("un 409 insufficient_stock se muestra sin cerrar el diálogo ni perder lo escrito", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      [`POST ${MOVEMENTS}`]: { status: 409, body: { detail: "insufficient_stock" } },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    await openMenu(user, /Ajustar stock/)
    const dialog = await screen.findByRole("dialog", { name: "Ajustar stock" })
    await user.selectOptions(within(dialog).getByLabelText("Tipo de ajuste"), "adjustment_out")
    await user.type(within(dialog).getByLabelText(/^Cantidad/), "999")
    await user.type(within(dialog).getByLabelText(/^Motivo/), "Pérdida")
    await user.click(within(dialog).getByRole("button", { name: "Registrar ajuste" }))
    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "No hay stock suficiente para este ajuste: el saldo no puede quedar negativo.",
    )
    expect(screen.getByRole("dialog", { name: "Ajustar stock" })).toBeTruthy()
    expect((within(dialog).getByLabelText(/^Cantidad/) as HTMLInputElement).value).toBe("999")
    expect((within(dialog).getByLabelText(/^Motivo/) as HTMLTextAreaElement).value).toBe("Pérdida")
    expect((within(dialog).getByLabelText("Tipo de ajuste") as HTMLSelectElement).value).toBe("adjustment_out")
    expect(within(dialog).getByRole("button", { name: "Registrar ajuste" }).hasAttribute("disabled")).toBe(false)
    expect(callsTo(calls, "POST", MOVEMENTS)).toHaveLength(1)
  })

  it.each([
    ["product_not_available", 409, "El producto no está disponible (está inactivo o fue eliminado)."],
    ["stock_out_of_range", 422, "La cantidad resultante supera el máximo que admite el stock."],
    ["reason_required", 422, "Indicá el motivo del ajuste."],
    ["initial_not_allowed", 422, "El movimiento inicial no se puede registrar a mano."],
    ["invalid_quantity", 422, "La cantidad no es válida."],
  ])("el código %s se muestra en español", async (code, status, text) => {
    mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      [`POST ${MOVEMENTS}`]: { status, body: { detail: code } },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    await openMenu(user, /Ajustar stock/)
    const dialog = await screen.findByRole("dialog", { name: "Ajustar stock" })
    await user.type(within(dialog).getByLabelText(/^Cantidad/), "1")
    await user.type(within(dialog).getByLabelText(/^Motivo/), "x")
    await user.click(within(dialog).getByRole("button", { name: "Registrar ajuste" }))
    expect((await within(dialog).findByRole("alert")).textContent).toContain(text)
  })

  it("deshabilita el botón en vuelo y no envía dos veces", async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      [`POST ${MOVEMENTS}`]: async () => {
        await gate
        return { status: 201, body: movement(1) }
      },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    await openMenu(user, /Ajustar stock/)
    const dialog = await screen.findByRole("dialog", { name: "Ajustar stock" })
    await user.type(within(dialog).getByLabelText(/^Cantidad/), "1")
    await user.type(within(dialog).getByLabelText(/^Motivo/), "x")
    const submit = within(dialog).getByRole("button", { name: "Registrar ajuste" })
    await user.click(submit)
    await waitFor(() => expect(submit.hasAttribute("disabled")).toBe(true))
    fireEvent.submit(submit.closest("form")!)
    release()
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(callsTo(calls, "POST", MOVEMENTS)).toHaveLength(1)
  })
})

describe("historial de stock", () => {
  const openHistory = async (user: User) => {
    await openMenu(user, /Historial de stock/)
    return screen.findByRole("dialog", { name: "Historial de stock" })
  }

  it("lista los movimientos con tipo en español, cantidad con signo, saldo, motivo y fecha de Buenos Aires", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      [`GET ${MOVEMENTS}`]: page([
        movement(3, { kind: "adjustment_out", quantity: "-3.000", balance_after: "17.000", reason: "Rotura", created_at: "2026-03-11T02:30:00Z" }),
        movement(2, { kind: "adjustment_in", quantity: "5.500", balance_after: "20.000", reason: "Conteo" }),
        movement(1, { kind: "initial", quantity: "15.000", balance_after: "15.000", reason: null }),
      ]),
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openHistory(user)
    const rows = await within(dialog).findAllByRole("row")
    // Encabezado + 3 movimientos, del más nuevo al más viejo (orden del servidor).
    expect(rows).toHaveLength(4)
    const out = within(rows[1])
    expect(out.getByText("Ajuste de salida")).toBeTruthy()
    expect(out.getByText("−3")).toBeTruthy()
    expect(out.getByText("17")).toBeTruthy()
    expect(out.getByText("Rotura")).toBeTruthy()
    // 02:30 UTC del 11/03 son las 23:30 del 10/03 en Buenos Aires (UTC-3).
    expect(out.getByText("10 mar 2026, 23:30")).toBeTruthy()
    const inbound = within(rows[2])
    expect(inbound.getByText("Ajuste de entrada")).toBeTruthy()
    expect(inbound.getByText("+5,5")).toBeTruthy()
    expect(inbound.getByText("20")).toBeTruthy()
    expect(inbound.getByText("10 mar 2026, 12:30")).toBeTruthy()
    const initial = within(rows[3])
    expect(initial.getByText("Stock inicial")).toBeTruthy()
    expect(initial.getByText("+15")).toBeTruthy()
    expect(query(callsTo(calls, "GET", MOVEMENTS)[0]).get("page")).toBe("1")
  })

  it("muestra carga, vacío y error con reintento", async () => {
    let mode: "error" | "empty" = "error"
    mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      [`GET ${MOVEMENTS}`]: async () => {
        await new Promise((resolve) => setTimeout(resolve, 50)) // deja ver el estado de carga
        return mode === "error" ? { status: 500, body: { detail: "boom" } } : { body: page([]) }
      },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openHistory(user)
    expect(within(dialog).getByRole("status", { name: "Cargando movimientos" })).toBeTruthy()
    const alert = await within(dialog).findByRole("alert")
    expect(alert.textContent).toContain("Ocurrió un error inesperado")
    mode = "empty"
    await user.click(within(alert).getByRole("button", { name: "Reintentar" }))
    expect(await within(dialog).findByText("Este producto todavía no tiene movimientos.")).toBeTruthy()
  })

  it("pagina el historial y vuelve a una página válida si queda fuera de rango", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      [`GET ${MOVEMENTS}`]: (call: RecordedCall) => {
        const n = Number(query(call).get("page") ?? "1")
        return { body: page([movement(n, { reason: `Motivo pág ${n}` })], 45, n) }
      },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openHistory(user)
    expect(await within(dialog).findByText("Motivo pág 1")).toBeTruthy()
    expect(within(dialog).getByText("Página 1 de 3")).toBeTruthy()
    await user.click(within(dialog).getByRole("button", { name: "Página siguiente" }))
    expect(await within(dialog).findByText("Motivo pág 2")).toBeTruthy()
    expect(query(last(callsTo(calls, "GET", MOVEMENTS))).get("page")).toBe("2")
  })

  it("una página fuera de rango vuelve a la última válida", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      [`GET ${MOVEMENTS}`]: (call: RecordedCall) => {
        const n = Number(query(call).get("page") ?? "1")
        // El historial "se acorta" mientras se pagina: la página 3 ya no existe y el total es de 5 filas.
        if (n >= 3) return { body: page([], 5, n) }
        return { body: page([movement(n, { reason: `Motivo pág ${n}` })], 45, n) }
      },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openHistory(user)
    await within(dialog).findByText("Motivo pág 1")
    await user.click(within(dialog).getByRole("button", { name: "Página siguiente" }))
    await within(dialog).findByText("Motivo pág 2")
    await user.click(within(dialog).getByRole("button", { name: "Página siguiente" }))
    await waitFor(() => expect(query(last(callsTo(calls, "GET", MOVEMENTS))).get("page")).toBe("1"))
    expect(await within(dialog).findByText("Motivo pág 1")).toBeTruthy()
    expect(within(dialog).queryByRole("status", { name: "Cargando movimientos" })).toBeNull()
  })
})
