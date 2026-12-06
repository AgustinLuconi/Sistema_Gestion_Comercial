// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import vectors from "../../contracts/pricing-vectors.json"
import { mockFetch, type RecordedCall } from "@/test/fetch-mock"
import {
  CAT1,
  CAT2,
  CATEGORIES,
  ID1,
  PRODUCTS,
  SUP1,
  SUP2,
  SUPPLIERS,
  callsTo,
  category,
  last,
  lookupRoutes,
  page,
  product,
  productId,
  productListCalls,
  query,
} from "@/test/product-fixtures"
import { renderWithProviders, testMe } from "@/test/render"

import { ProductsScreen } from "./products-screen"

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  vi.unstubAllGlobals()
})

type User = ReturnType<typeof userEvent.setup>

const openCreate = async (user: User) => {
  await screen.findByText("Producto 1")
  await user.click(screen.getByRole("button", { name: "Nuevo producto" }))
  return screen.findByRole("dialog", { name: "Nuevo producto" })
}

const openEdit = async (user: User, name = "Producto 1") => {
  await screen.findByText(name)
  await user.click(screen.getByRole("button", { name: `Acciones de ${name}` }))
  await user.click(await screen.findByRole("menuitem", { name: /Editar/ }))
  return screen.findByRole("dialog", { name: "Editar producto" })
}

/** Número en formato es-AR con los cuatro decimales del vector (`163.3500` → `163,3500`). */
const ar = (price: string) => {
  const [int, frac] = price.split(".")
  return `$${int.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${frac}`
}

describe("lista", () => {
  it("muestra el estado de carga y luego la lista con categoría, proveedor, costo y precio", async () => {
    mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1), product(2, { category_id: CAT2, supplier_id: null })]) })
    renderWithProviders(<ProductsScreen />)
    expect(await screen.findByRole("status", { name: "Cargando productos" })).toBeTruthy()
    expect(await screen.findByText("Producto 1")).toBeTruthy()
    expect(screen.queryByRole("status", { name: "Cargando productos" })).toBeNull()
    const row = screen.getByText("Producto 1").closest("tr")!
    expect(within(row).getByText("SKU-1")).toBeTruthy()
    expect(within(row).getByText("Computadoras")).toBeTruthy()
    expect(within(row).getByText("Dell Technologies")).toBeTruthy()
    expect(within(row).getByText("$100,00")).toBeTruthy()
    expect(within(row).getByText("$163,35")).toBeTruthy()
    expect(within(row).getByText("En stock")).toBeTruthy()
    expect(within(screen.getByText("Producto 2").closest("tr")!).getByText("Periféricos")).toBeTruthy()
  })

  it("el nivel de stock de cada fila sigue la regla del servidor", async () => {
    mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([
        product(1),
        product(2, { stock_quantity: "5.000" }),
        product(3, { stock_quantity: "0.000" }),
        product(4, { stock_quantity: "2.000", min_stock: null }),
      ]),
    })
    renderWithProviders(<ProductsScreen />)
    await screen.findByText("Producto 1")
    const badge = (n: number) => within(screen.getByText(`Producto ${n}`).closest("tr")!)
    expect(badge(1).getByText("En stock")).toBeTruthy()
    expect(badge(2).getByText("Stock bajo")).toBeTruthy()
    expect(badge(3).getByText("Sin stock")).toBeTruthy()
    expect(badge(4).getByText("En stock")).toBeTruthy()
  })

  it("distingue el producto inactivo con una insignia de texto además del estilo", async () => {
    mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1), product(2, { status: "inactive" })]) })
    renderWithProviders(<ProductsScreen />)
    await screen.findByText("Producto 1")
    const active = screen.getByText("Producto 1").closest("tr")!
    const inactive = screen.getByText("Producto 2").closest("tr")!
    expect(within(active).getByText("Activo")).toBeTruthy()
    expect(within(inactive).getByText("Inactivo")).toBeTruthy()
    expect(within(inactive).queryByText("Activo")).toBeNull()
    expect(inactive.getAttribute("data-inactive")).toBe("true")
    expect(active.getAttribute("data-inactive")).toBeNull()
  })

  it("sin productos ni filtros invita a crear el primero", async () => {
    mockFetch({ ...lookupRoutes, [PRODUCTS]: page([]) })
    renderWithProviders(<ProductsScreen />)
    expect(await screen.findByText("Todavía no hay productos")).toBeTruthy()
    expect(screen.getByText(/Nuevo producto/, { selector: "p *, p" })).toBeTruthy()
    expect(screen.queryByText("No hay productos con esos filtros")).toBeNull()
  })

  it("sin resultados con filtros lo dice y permite limpiarlos", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: (call: RecordedCall) =>
        query(call).get("status") ? { body: page([]) } : { body: page([product(1)]) },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    await screen.findByText("Producto 1")
    await user.click(screen.getByRole("button", { name: /Filtros/ }))
    await user.selectOptions(screen.getByLabelText("Estado"), "inactive")
    expect(await screen.findByText("No hay productos con esos filtros")).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    expect(await screen.findByText("Producto 1")).toBeTruthy()
    expect(query(last(productListCalls(calls))).has("status")).toBe(false)
  })

  it("muestra el error con un botón para reintentar", async () => {
    let fail = true
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: () => (fail ? { status: 500, body: { detail: "boom" } } : { body: page([product(1)]) }),
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toContain("Ocurrió un error inesperado")
    fail = false
    await user.click(within(alert).getByRole("button", { name: "Reintentar" }))
    expect(await screen.findByText("Producto 1")).toBeTruthy()
    expect(productListCalls(calls)).toHaveLength(2)
  })

  it("la búsqueda envía q una sola vez tras el retardo y vuelve a la página 1", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: (call: RecordedCall) =>
        query(call).get("q") ? { body: page([product(7)]) } : { body: page([product(1)], 45) },
    })
    renderWithProviders(<ProductsScreen />)
    await screen.findByText("Producto 1")
    fireEvent.click(screen.getByRole("button", { name: "Página siguiente" }))
    await waitFor(() => expect(query(last(productListCalls(calls))).get("page")).toBe("2"))
    await screen.findByText("Producto 1")
    const before = productListCalls(calls).length

    vi.useFakeTimers()
    const input = screen.getByRole("searchbox", { name: "Buscar productos" })
    fireEvent.change(input, { target: { value: "a" } })
    await act(async () => vi.advanceTimersByTime(200))
    fireEvent.change(input, { target: { value: "ab" } })
    await act(async () => vi.advanceTimersByTime(200))
    fireEvent.change(input, { target: { value: "abc" } })
    await act(async () => vi.advanceTimersByTime(299))
    expect(productListCalls(calls)).toHaveLength(before)
    await act(async () => vi.advanceTimersByTime(1))
    await act(async () => vi.advanceTimersByTimeAsync(50))
    vi.useRealTimers()

    expect(await screen.findByText("Producto 7")).toBeTruthy()
    const added = productListCalls(calls).slice(before)
    expect(added).toHaveLength(1)
    expect(query(added[0]).get("q")).toBe("abc")
    expect(query(added[0]).get("page")).toBe("1")
  })

  it("el placeholder describe lo que busca la API (nombre y SKU)", async () => {
    mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1)]) })
    renderWithProviders(<ProductsScreen />)
    const input = await screen.findByRole("searchbox", { name: "Buscar productos" })
    expect(input.getAttribute("placeholder")).toBe("Buscar por nombre o SKU...")
  })

  it("los filtros de categoría, proveedor, estado y nivel de stock llegan como parámetros", async () => {
    const { calls } = mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1)]) })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    await screen.findByText("Producto 1")
    expect(query(productListCalls(calls)[0]).get("page_size")).toBe("20")
    await user.click(screen.getByRole("button", { name: /Filtros/ }))
    await user.selectOptions(await screen.findByLabelText("Categoría"), CAT2)
    await waitFor(() => expect(query(last(productListCalls(calls))).get("category_id")).toBe(CAT2))
    await user.selectOptions(screen.getByLabelText("Proveedor"), SUP2)
    await waitFor(() => expect(query(last(productListCalls(calls))).get("supplier_id")).toBe(SUP2))
    await user.selectOptions(screen.getByLabelText("Estado"), "active")
    await waitFor(() => expect(query(last(productListCalls(calls))).get("status")).toBe("active"))
    const stockSelect = screen.getByLabelText("Nivel de stock") as HTMLSelectElement
    expect(Array.from(stockSelect.options).map((o) => [o.value, o.textContent])).toEqual([
      ["all", "Todos"],
      ["en_stock", "En stock"],
      ["bajo", "Stock bajo"],
      ["sin_stock", "Sin stock"],
    ])
    for (const level of ["en_stock", "bajo", "sin_stock"]) {
      await user.selectOptions(stockSelect, level)
      await waitFor(() => expect(query(last(productListCalls(calls))).get("stock_level")).toBe(level))
    }
    const finalQuery = query(last(productListCalls(calls)))
    expect(finalQuery.get("category_id")).toBe(CAT2)
    expect(finalQuery.get("supplier_id")).toBe(SUP2)
    expect(finalQuery.get("status")).toBe("active")
    await user.selectOptions(stockSelect, "all")
    await waitFor(() => expect(query(last(productListCalls(calls))).has("stock_level")).toBe(false))
  })

  it("cambiar de página consulta la página pedida", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: (call: RecordedCall) => {
        const n = Number(query(call).get("page") ?? "1")
        return { body: page([product(n)], 45, n) }
      },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    await screen.findByText("Producto 1")
    expect(screen.getByText("Página 1 de 3")).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Página siguiente" }))
    expect(await screen.findByText("Producto 2")).toBeTruthy()
    expect(query(last(productListCalls(calls))).get("page")).toBe("2")
  })

  it("no muestra ventas, imágenes, métricas inventadas ni datos de ejemplo", async () => {
    mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1)]) })
    renderWithProviders(<ProductsScreen />)
    await screen.findByText("Producto 1")
    expect(screen.queryByText(/Laptop Dell/)).toBeNull()
    expect(screen.queryByText("Valor total")).toBeNull()
    expect(screen.queryByText("Total productos")).toBeNull()
  })

  it("sin catalog.manage no hay acciones de escritura", async () => {
    mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1)]) })
    renderWithProviders(<ProductsScreen />, {
      me: { ...testMe, role: "cashier", permissions: ["catalog.read"] },
    })
    await screen.findByText("Producto 1")
    expect(screen.queryByRole("button", { name: "Nuevo producto" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Acciones de Producto 1" })).toBeNull()
  })

  it("borrar el único elemento de la última página vuelve a una página válida", async () => {
    const all = Array.from({ length: 21 }, (_, i) => product(i + 1))
    const removed = new Set<string>()
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: (call: RecordedCall) => {
        const n = Number(query(call).get("page") ?? "1")
        const rest = all.filter((p) => !removed.has(p.id))
        return { body: page(rest.slice((n - 1) * 20, n * 20), rest.length, n) }
      },
      [`DELETE /api/v1/products/${productId(21)}`]: () => {
        removed.add(productId(21))
        return { status: 204 }
      },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    await screen.findByText("Producto 1")
    await user.click(screen.getByRole("button", { name: "Página siguiente" }))
    await screen.findByText("Producto 21")
    await user.click(screen.getByRole("button", { name: "Acciones de Producto 21" }))
    await user.click(await screen.findByRole("menuitem", { name: /Eliminar/ }))
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Eliminar" }))
    expect(await screen.findByText("Producto 20")).toBeTruthy()
    expect(screen.queryByText("Todavía no hay productos")).toBeNull()
    expect(query(last(productListCalls(calls))).get("page")).toBe("1")
  })

  it("una página vacía con total inconsistente no deja un skeleton eterno", async () => {
    mockFetch({ ...lookupRoutes, [PRODUCTS]: page([], 5, 1) })
    renderWithProviders(<ProductsScreen />)
    expect(await screen.findByText("Todavía no hay productos")).toBeTruthy()
    expect(screen.queryByRole("status", { name: "Cargando productos" })).toBeNull()
  })
})

describe("borrado", () => {
  it("pide confirmación, llama DELETE y refresca", async () => {
    let deleted = false
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: () => ({ body: page(deleted ? [] : [product(1)]) }),
      [`DELETE /api/v1/products/${ID1}`]: () => {
        deleted = true
        return { status: 204 }
      },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    await screen.findByText("Producto 1")
    await user.click(screen.getByRole("button", { name: "Acciones de Producto 1" }))
    await user.click(await screen.findByRole("menuitem", { name: /Eliminar/ }))
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog.textContent).toContain("Producto 1")
    expect(callsTo(calls, "DELETE", `/api/v1/products/${ID1}`)).toHaveLength(0)
    await user.click(within(dialog).getByRole("button", { name: "Eliminar" }))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
    expect(await screen.findByText("Todavía no hay productos")).toBeTruthy()
  })

  it("un 404 product_not_found al borrar muestra el mensaje y refresca la lista", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      [`DELETE /api/v1/products/${ID1}`]: { status: 404, body: { detail: "product_not_found" } },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    await screen.findByText("Producto 1")
    const before = productListCalls(calls).length
    await user.click(screen.getByRole("button", { name: "Acciones de Producto 1" }))
    await user.click(await screen.findByRole("menuitem", { name: /Eliminar/ }))
    const dialog = await screen.findByRole("alertdialog")
    await user.click(within(dialog).getByRole("button", { name: "Eliminar" }))
    expect(await within(dialog).findByText("El producto no existe o fue eliminado.")).toBeTruthy()
    await waitFor(() => expect(productListCalls(calls).length).toBeGreaterThan(before))
  })
})

describe("modal: vista previa del precio", () => {
  const fill = (dialog: HTMLElement, v: (typeof vectors)[number]) => {
    const set = (label: RegExp, value: string) =>
      fireEvent.change(within(dialog).getByLabelText(label), { target: { value } })
    set(/^Precio de costo/, v.cost)
    set(/^IVA/, v.iva_pct)
    set(/^Ganancias/, v.ganancias_pct)
    set(/^IIBB/, v.iibb_pct)
    set(/^Otros/, v.otros_pct)
    set(/^Margen de ganancia/, v.markup_pct)
  }
  const preview = (dialog: HTMLElement) => within(dialog).getByRole("status", { name: "Precio de venta estimado" })

  // Los vectores con porcentajes de 1000 superan el límite del API (999,9999): la vista previa no los acepta.
  const inApi = vectors.filter((v) =>
    [v.markup_pct, v.iva_pct, v.ganancias_pct, v.iibb_pct, v.otros_pct].every((p) => Number(p) < 1000),
  )

  it.each(inApi)("coincide con el vector compartido: $name", async (v) => {
    mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1)]) })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    fill(dialog, v)
    expect(preview(dialog).textContent).toBe(ar(v.sale_price))
  })

  it("se actualiza al cambiar un porcentaje", async () => {
    mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1)]) })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    fill(dialog, vectors[0]) // costo 100, IVA 21, margen 35 -> 163,3500
    expect(preview(dialog).textContent).toBe("$163,3500")
    fireEvent.change(within(dialog).getByLabelText(/^IVA/), { target: { value: "10" } })
    expect(preview(dialog).textContent).toBe("$148,5000")
    fireEvent.change(within(dialog).getByLabelText(/^Margen de ganancia/), { target: { value: "0" } })
    expect(preview(dialog).textContent).toBe("$110,0000")
  })

  it("con una entrada inválida muestra un guion y un aviso, no un precio de cero", async () => {
    mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1)]) })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    // Sin costo todavía.
    expect(preview(dialog).textContent).toBe("—")
    fillValid(dialog)
    expect(preview(dialog).textContent).toBe("$163,3500")
    fireEvent.change(within(dialog).getByLabelText(/^IVA/), { target: { value: "abc" } })
    expect(preview(dialog).textContent).toBe("—")
    expect(within(dialog).getByText(/Estimado: revisá los valores/)).toBeTruthy()
    expect(within(dialog).queryByText("$0,0000")).toBeNull()
  })

  it("muestra total de impuestos, ganancia y margen real exactos y los actualiza", async () => {
    mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1)]) })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    const out = (name: string) => within(dialog).getByRole("status", { name }).textContent
    fill(dialog, vectors[0]) // costo 100, IVA 21, margen 35: precio 163,35
    expect(out("Total impuestos")).toBe("21,00%")
    expect(out("Ganancia")).toBe("$63,35") // 163,35 - 100
    expect(out("Margen real")).toBe("38,78%") // 63,35 / 163,35 = 0,38781...
    fireEvent.change(within(dialog).getByLabelText(/^IVA/), { target: { value: "10" } })
    fireEvent.change(within(dialog).getByLabelText(/^Otros/), { target: { value: "2.5" } })
    // precio = 100 * 1,125 * 1,35 = 151,875 -> 151,8750; ganancia 51,875 -> $51,875; margen 34,156...
    expect(out("Precio de venta estimado")).toBe("$151,8750")
    expect(out("Total impuestos")).toBe("12,50%")
    expect(out("Ganancia")).toBe("$51,875")
    expect(out("Margen real")).toBe("34,16%") // 51,875 / 151,875 = 0,341563...
  })

  it("con una entrada inválida las tres cifras muestran un guion", async () => {
    mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1)]) })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    for (const name of ["Total impuestos", "Ganancia", "Margen real"]) {
      expect(within(dialog).getByRole("status", { name }).textContent).toBe("—")
    }
    fill(dialog, vectors[0])
    fireEvent.change(within(dialog).getByLabelText(/^IVA/), { target: { value: "abc" } })
    for (const name of ["Total impuestos", "Ganancia", "Margen real"]) {
      expect(within(dialog).getByRole("status", { name }).textContent).toBe("—")
    }
  })

  it("con precio 0 el margen real es un guion", async () => {
    mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1)]) })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    fill(dialog, vectors[1]) // todo en cero
    expect(within(dialog).getByRole("status", { name: "Precio de venta estimado" }).textContent).toBe("$0,0000")
    expect(within(dialog).getByRole("status", { name: "Ganancia" }).textContent).toBe("$0,00")
    expect(within(dialog).getByRole("status", { name: "Margen real" }).textContent).toBe("—")
    expect(within(dialog).getByRole("status", { name: "Total impuestos" }).textContent).toBe("0,00%")
  })

  it("aclara que el precio guardado lo calcula el servidor", async () => {
    mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1)]) })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    expect(within(dialog).getByText(/lo calcula el servidor al guardar/)).toBeTruthy()
  })

  function fillValid(dialog: HTMLElement) {
    fill(dialog, vectors[0])
  }
})

describe("modal: alta", () => {
  const typeBasics = async (user: User, dialog: HTMLElement) => {
    await user.type(within(dialog).getByLabelText(/^Nombre/), "  Producto 9 ")
    await user.type(within(dialog).getByLabelText(/^SKU/), " SKU-9 ")
    await user.selectOptions(within(dialog).getByLabelText(/^Categoría/), CAT1)
    await user.type(within(dialog).getByLabelText(/^Precio de costo/), "100")
  }

  it("el alta envía los campos normalizados con initial_stock, y los vacíos como null", async () => {
    let created = false
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: () => ({ body: page(created ? [product(1), product(9)] : [product(1)]) }),
      "POST /api/v1/products": () => {
        created = true
        return { status: 201, body: product(9) }
      },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    await typeBasics(user, dialog)
    await user.type(within(dialog).getByLabelText(/^Stock inicial/), "12.5")
    await user.click(within(dialog).getByRole("button", { name: "Crear producto" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(callsTo(calls, "POST", "/api/v1/products")[0].body).toEqual({
      name: "Producto 9",
      sku: "SKU-9",
      description: null,
      category_id: CAT1,
      supplier_id: null,
      cost: "100.0000",
      markup_pct: "35.0000",
      iva_pct: "21.0000",
      ganancias_pct: "0.0000",
      iibb_pct: "0.0000",
      otros_pct: "0.0000",
      min_stock: null,
      max_stock: null,
      status: "active",
      initial_stock: "12.500",
    })
    expect(await screen.findByText("Producto 9")).toBeTruthy()
  })

  it("sin stock inicial manda initial_stock en cero (el servidor no registra movimiento)", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      "POST /api/v1/products": { status: 201, body: product(9) },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    await typeBasics(user, dialog)
    await user.click(within(dialog).getByRole("button", { name: "Crear producto" }))
    await waitFor(() => expect(callsTo(calls, "POST", "/api/v1/products")).toHaveLength(1))
    expect(callsTo(calls, "POST", "/api/v1/products")[0].body).toMatchObject({ initial_stock: "0.000" })
  })

  it("el selector de proveedor ofrece los primeros 200 y la opción sin proveedor", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      "POST /api/v1/products": { status: 201, body: product(9) },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    expect(query(callsTo(calls, "GET", "/api/v1/suppliers")[0]).get("page_size")).toBe("200")
    const select = within(dialog).getByLabelText("Proveedor") as HTMLSelectElement
    await waitFor(() => expect(select.options.length).toBe(3))
    expect(Array.from(select.options).map((o) => [o.value, o.textContent])).toEqual([
      ["", "Sin proveedor"],
      [SUP1, "Dell Technologies"],
      [SUP2, "Logitech"],
    ])
    await typeBasics(user, dialog)
    await user.selectOptions(select, SUP2)
    await user.click(within(dialog).getByRole("button", { name: "Crear producto" }))
    await waitFor(() => expect(callsTo(calls, "POST", "/api/v1/products")).toHaveLength(1))
    expect(callsTo(calls, "POST", "/api/v1/products")[0].body).toMatchObject({ supplier_id: SUP2 })
  })

  it("nombre, SKU, categoría y costo son obligatorios y no se llama a la API sin ellos", async () => {
    const { calls } = mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1)]) })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    await user.click(within(dialog).getByRole("button", { name: "Crear producto" }))
    expect(await within(dialog).findByText("Ingresá el nombre del producto.")).toBeTruthy()
    expect(within(dialog).getByText("Ingresá el SKU.")).toBeTruthy()
    expect(within(dialog).getByText("Elegí una categoría.")).toBeTruthy()
    expect(within(dialog).getByText("Ingresá un costo válido, con hasta 4 decimales.")).toBeTruthy()
    expect(callsTo(calls, "POST", "/api/v1/products")).toHaveLength(0)
  })

  it("un stock mínimo mayor que el máximo no se envía", async () => {
    const { calls } = mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1)]) })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    await typeBasics(user, dialog)
    await user.type(within(dialog).getByLabelText(/^Stock mínimo/), "10")
    await user.type(within(dialog).getByLabelText(/^Stock máximo/), "5")
    await user.click(within(dialog).getByRole("button", { name: "Crear producto" }))
    const message = await within(dialog).findByText("El stock mínimo no puede ser mayor que el máximo.")
    expect(within(dialog).getByLabelText(/^Stock mínimo/).getAttribute("aria-describedby")).toBe(message.id)
    expect(callsTo(calls, "POST", "/api/v1/products")).toHaveLength(0)
  })

  it("un 409 sku_taken se muestra junto al campo SKU sin cerrar ni perder lo escrito", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      "POST /api/v1/products": { status: 409, body: { detail: "sku_taken" } },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    await typeBasics(user, dialog)
    await user.click(within(dialog).getByRole("button", { name: "Crear producto" }))
    const message = await within(dialog).findByText("Ya existe un producto con ese SKU.")
    const sku = within(dialog).getByLabelText(/^SKU/) as HTMLInputElement
    expect(sku.getAttribute("aria-invalid")).toBe("true")
    expect(sku.getAttribute("aria-describedby")).toBe(message.id)
    expect(screen.getByRole("dialog")).toBeTruthy()
    expect(sku.value).toBe(" SKU-9 ")
    expect((within(dialog).getByLabelText(/^Nombre/) as HTMLInputElement).value).toBe("  Producto 9 ")
    expect(within(dialog).getByRole("button", { name: "Crear producto" }).hasAttribute("disabled")).toBe(false)
    expect(callsTo(calls, "POST", "/api/v1/products")).toHaveLength(1)
  })

  it.each([
    ["sale_price_out_of_range", 422, "El precio de venta calculado queda fuera del rango permitido."],
    ["category_not_found", 422, "La categoría no existe o fue eliminada."],
    ["supplier_not_found", 422, "El proveedor no existe o fue eliminado."],
  ])("el código %s se muestra en español arriba del formulario", async (code, status, text) => {
    mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      "POST /api/v1/products": { status, body: { detail: code } },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    await typeBasics(user, dialog)
    await user.click(within(dialog).getByRole("button", { name: "Crear producto" }))
    expect((await within(dialog).findByRole("alert")).textContent).toContain(text)
    expect(screen.getByRole("dialog")).toBeTruthy()
  })

  it("un 422 invalid_stock_range del servidor se muestra junto al stock mínimo", async () => {
    mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      "POST /api/v1/products": { status: 422, body: { detail: "invalid_stock_range" } },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    await typeBasics(user, dialog)
    await user.click(within(dialog).getByRole("button", { name: "Crear producto" }))
    const message = await within(dialog).findByText("El stock mínimo no puede ser mayor que el máximo.")
    expect(within(dialog).getByLabelText(/^Stock mínimo/).getAttribute("aria-describedby")).toBe(message.id)
  })

  it("el botón se deshabilita en vuelo y no envía dos veces", async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      "POST /api/v1/products": async () => {
        await gate
        return { status: 201, body: product(9) }
      },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    await typeBasics(user, dialog)
    const submit = within(dialog).getByRole("button", { name: "Crear producto" })
    await user.click(submit)
    await waitFor(() => expect(submit.hasAttribute("disabled")).toBe(true))
    fireEvent.submit(submit.closest("form")!)
    release()
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(callsTo(calls, "POST", "/api/v1/products")).toHaveLength(1)
  })
})

describe("modal: edición", () => {
  it("no ofrece stock inicial y precarga los valores del producto", async () => {
    mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1)]) })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openEdit(user)
    expect(within(dialog).queryByLabelText(/Stock inicial/)).toBeNull()
    expect((within(dialog).getByLabelText(/^Nombre/) as HTMLInputElement).value).toBe("Producto 1")
    expect((within(dialog).getByLabelText(/^Precio de costo/) as HTMLInputElement).value).toBe("100.0000")
    expect((within(dialog).getByLabelText(/^Categoría/) as HTMLSelectElement).value).toBe(CAT1)
    expect(within(dialog).getByRole("status", { name: "Precio de venta estimado" }).textContent).toBe("$163,3500")
  })

  it("envía solo lo cambiado y muestra el precio guardado que devuelve el servidor, no la vista previa", async () => {
    let saved = false
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: () => ({
        body: page([saved ? product(1, { cost: "200.0000", sale_price: "999.0000" }) : product(1)]),
      }),
      [`PATCH /api/v1/products/${ID1}`]: () => {
        saved = true
        return { body: product(1, { cost: "200.0000", sale_price: "999.0000" }) }
      },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openEdit(user)
    const cost = within(dialog).getByLabelText(/^Precio de costo/)
    await user.clear(cost)
    await user.type(cost, "200")
    expect(within(dialog).getByRole("status", { name: "Precio de venta estimado" }).textContent).toBe("$326,7000")
    await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    const patch = callsTo(calls, "PATCH", `/api/v1/products/${ID1}`)
    expect(patch).toHaveLength(1)
    expect(patch[0].body).toEqual({ cost: "200.0000" })
    const row = screen.getByText("Producto 1").closest("tr")!
    expect(await within(row).findByText("$999,00")).toBeTruthy()
    expect(within(row).queryByText("$326,70")).toBeNull()
    expect(within(row).getByText("$200,00")).toBeTruthy()
  })

  it("sin cambios no llama a la API y cierra", async () => {
    const { calls } = mockFetch({ ...lookupRoutes, [PRODUCTS]: page([product(1)]) })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openEdit(user)
    // Reescribir el mismo costo con otra forma (100 = 100.0000) tampoco cuenta como cambio.
    const cost = within(dialog).getByLabelText(/^Precio de costo/)
    await user.clear(cost)
    await user.type(cost, "100")
    await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0)
  })

  it("vaciar un campo opcional lo envía como null", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      [`PATCH /api/v1/products/${ID1}`]: { body: product(1) },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openEdit(user)
    await user.clear(within(dialog).getByLabelText(/^Descripción/))
    await user.clear(within(dialog).getByLabelText(/^Stock mínimo/))
    await user.clear(within(dialog).getByLabelText(/^Stock máximo/))
    await user.selectOptions(within(dialog).getByLabelText("Proveedor"), "")
    await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(callsTo(calls, "PATCH", `/api/v1/products/${ID1}`)[0].body).toEqual({
      description: null,
      min_stock: null,
      max_stock: null,
      supplier_id: null,
    })
  })

  it("cambiar el estado a inactivo envía solo el estado", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      [`PATCH /api/v1/products/${ID1}`]: { body: product(1, { status: "inactive" }) },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openEdit(user)
    await user.selectOptions(within(dialog).getByLabelText("Estado"), "inactive")
    await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(callsTo(calls, "PATCH", `/api/v1/products/${ID1}`)[0].body).toEqual({ status: "inactive" })
  })

  it("un 409 sku_taken al editar se muestra junto al SKU", async () => {
    mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      [`PATCH /api/v1/products/${ID1}`]: { status: 409, body: { detail: "sku_taken" } },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openEdit(user)
    const sku = within(dialog).getByLabelText(/^SKU/)
    await user.clear(sku)
    await user.type(sku, "OTRO")
    await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
    const message = await within(dialog).findByText("Ya existe un producto con ese SKU.")
    expect(sku.getAttribute("aria-describedby")).toBe(message.id)
    expect(screen.getByRole("dialog")).toBeTruthy()
  })

  it("un 404 product_not_found al editar muestra el mensaje y refresca la lista", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      [`PATCH /api/v1/products/${ID1}`]: { status: 404, body: { detail: "product_not_found" } },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openEdit(user)
    const before = productListCalls(calls).length
    await user.clear(within(dialog).getByLabelText(/^Nombre/))
    await user.type(within(dialog).getByLabelText(/^Nombre/), "Otro")
    await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
    expect((await within(dialog).findByRole("alert")).textContent).toContain("El producto no existe o fue eliminado.")
    await waitFor(() => expect(productListCalls(calls).length).toBeGreaterThan(before))
  })
})

describe("categorías", () => {
  it("crear una categoría desde el modal la deja seleccionada", async () => {
    let created = false
    const { calls } = mockFetch({
      [CATEGORIES]: () => ({
        body: page(
          [category(CAT1, "Computadoras"), category(CAT2, "Periféricos"), ...(created ? [category("10000000-0000-0000-0000-000000000003", "Accesorios")] : [])],
          created ? 3 : 2,
          1,
          200,
        ),
      }),
      [SUPPLIERS]: lookupRoutes[SUPPLIERS],
      [PRODUCTS]: page([product(1)]),
      "POST /api/v1/categories": () => {
        created = true
        return { status: 201, body: category("10000000-0000-0000-0000-000000000003", "Accesorios") }
      },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    await user.click(within(dialog).getByRole("button", { name: "Administrar categorías" }))
    const catDialog = await screen.findByRole("dialog", { name: "Categorías" })
    await user.type(within(catDialog).getByLabelText("Nueva categoría"), "  Accesorios ")
    await user.click(within(catDialog).getByRole("button", { name: "Agregar" }))
    await waitFor(() => expect(callsTo(calls, "POST", "/api/v1/categories")).toHaveLength(1))
    expect(callsTo(calls, "POST", "/api/v1/categories")[0].body).toEqual({ name: "Accesorios" })
    expect(await within(catDialog).findByText("Accesorios")).toBeTruthy()
    await user.click(within(catDialog).getByRole("button", { name: "Cerrar" }))
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Categorías" })).toBeNull())
    const select = within(screen.getByRole("dialog", { name: "Nuevo producto" })).getByLabelText(/^Categoría/) as HTMLSelectElement
    expect(select.value).toBe("10000000-0000-0000-0000-000000000003")
    expect(select.selectedOptions[0].textContent).toBe("Accesorios")
  })

  it("una categoría creada y luego borrada ya no aparece en el selector", async () => {
    const NEW = "10000000-0000-0000-0000-000000000003"
    let state: "base" | "created" | "deleted" = "base"
    mockFetch({
      [CATEGORIES]: () => ({
        body: page(
          [category(CAT1, "Computadoras"), ...(state === "created" ? [category(NEW, "Accesorios")] : [])],
          1,
          1,
          200,
        ),
      }),
      [SUPPLIERS]: lookupRoutes[SUPPLIERS],
      [PRODUCTS]: page([product(1)]),
      "POST /api/v1/categories": () => {
        state = "created"
        return { status: 201, body: category(NEW, "Accesorios") }
      },
      [`DELETE /api/v1/categories/${NEW}`]: () => {
        state = "deleted"
        return { status: 204 }
      },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    await user.click(within(dialog).getByRole("button", { name: "Administrar categorías" }))
    const catDialog = await screen.findByRole("dialog", { name: "Categorías" })
    await user.type(within(catDialog).getByLabelText("Nueva categoría"), "Accesorios")
    await user.click(within(catDialog).getByRole("button", { name: "Agregar" }))
    await within(catDialog).findByText("Accesorios")
    await user.click(within(catDialog).getByRole("button", { name: "Eliminar Accesorios" }))
    await user.click(within(catDialog).getByRole("button", { name: "Confirmar eliminación de Accesorios" }))
    await waitFor(() => expect(within(catDialog).queryByText("Accesorios")).toBeNull())
    await user.click(within(catDialog).getByRole("button", { name: "Cerrar" }))
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Categorías" })).toBeNull())
    const select = within(screen.getByRole("dialog", { name: "Nuevo producto" })).getByLabelText(/^Categoría/) as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(["Seleccionar categoría", "Computadoras"])
    expect(select.value).toBe("")
  })

  it("renombrar una categoría envía PATCH y refresca también la lista de productos", async () => {
    let renamed = false
    const { calls } = mockFetch({
      [CATEGORIES]: () => ({
        body: page([category(CAT1, renamed ? "Notebooks" : "Computadoras"), category(CAT2, "Periféricos")], 2, 1, 200),
      }),
      [SUPPLIERS]: lookupRoutes[SUPPLIERS],
      [PRODUCTS]: page([product(1)]),
      [`PATCH /api/v1/categories/${CAT1}`]: () => {
        renamed = true
        return { body: category(CAT1, "Notebooks") }
      },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    await user.click(within(dialog).getByRole("button", { name: "Administrar categorías" }))
    const catDialog = await screen.findByRole("dialog", { name: "Categorías" })
    const before = productListCalls(calls).length
    await user.click(await within(catDialog).findByRole("button", { name: "Renombrar Computadoras" }))
    const input = within(catDialog).getByLabelText("Nombre de la categoría")
    await user.clear(input)
    await user.type(input, "Notebooks")
    await user.click(within(catDialog).getByRole("button", { name: "Guardar" }))
    expect(await within(catDialog).findByText("Notebooks")).toBeTruthy()
    expect(callsTo(calls, "PATCH", `/api/v1/categories/${CAT1}`)[0].body).toEqual({ name: "Notebooks" })
    await waitFor(() => expect(productListCalls(calls).length).toBeGreaterThan(before))
  })

  it("un nombre repetido muestra category_name_taken sin cerrar el diálogo", async () => {
    mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      "POST /api/v1/categories": { status: 409, body: { detail: "category_name_taken" } },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    await user.click(within(dialog).getByRole("button", { name: "Administrar categorías" }))
    const catDialog = await screen.findByRole("dialog", { name: "Categorías" })
    await user.type(within(catDialog).getByLabelText("Nueva categoría"), "Computadoras")
    await user.click(within(catDialog).getByRole("button", { name: "Agregar" }))
    expect((await within(catDialog).findByRole("alert")).textContent).toContain("Ya existe una categoría con ese nombre.")
    expect((within(catDialog).getByLabelText("Nueva categoría") as HTMLInputElement).value).toBe("Computadoras")
  })

  it("borrar una categoría en uso muestra category_in_use y la deja en la lista", async () => {
    const { calls } = mockFetch({
      ...lookupRoutes,
      [PRODUCTS]: page([product(1)]),
      [`DELETE /api/v1/categories/${CAT2}`]: { status: 409, body: { detail: "category_in_use" } },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    await user.click(within(dialog).getByRole("button", { name: "Administrar categorías" }))
    const catDialog = await screen.findByRole("dialog", { name: "Categorías" })
    await user.click(await within(catDialog).findByRole("button", { name: "Eliminar Periféricos" }))
    await user.click(within(catDialog).getByRole("button", { name: "Confirmar eliminación de Periféricos" }))
    expect((await within(catDialog).findByRole("alert")).textContent).toContain(
      "La categoría tiene productos: movelos a otra categoría antes de borrarla.",
    )
    expect(callsTo(calls, "DELETE", `/api/v1/categories/${CAT2}`)).toHaveLength(1)
    expect(within(catDialog).getByText("Periféricos")).toBeTruthy()
  })

  it("borrar una categoría libre llama DELETE y refresca", async () => {
    let deleted = false
    const { calls } = mockFetch({
      [CATEGORIES]: () => ({
        body: page(deleted ? [category(CAT1, "Computadoras")] : [category(CAT1, "Computadoras"), category(CAT2, "Periféricos")], 2, 1, 200),
      }),
      [SUPPLIERS]: lookupRoutes[SUPPLIERS],
      [PRODUCTS]: page([product(1)]),
      [`DELETE /api/v1/categories/${CAT2}`]: () => {
        deleted = true
        return { status: 204 }
      },
    })
    const user = userEvent.setup()
    renderWithProviders(<ProductsScreen />)
    const dialog = await openCreate(user)
    await user.click(within(dialog).getByRole("button", { name: "Administrar categorías" }))
    const catDialog = await screen.findByRole("dialog", { name: "Categorías" })
    await user.click(await within(catDialog).findByRole("button", { name: "Eliminar Periféricos" }))
    await user.click(within(catDialog).getByRole("button", { name: "Confirmar eliminación de Periféricos" }))
    await waitFor(() => expect(within(catDialog).queryByText("Periféricos")).toBeNull())
    expect(callsTo(calls, "DELETE", `/api/v1/categories/${CAT2}`)).toHaveLength(1)
  })
})
