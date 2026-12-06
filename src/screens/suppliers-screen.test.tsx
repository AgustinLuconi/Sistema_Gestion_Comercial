// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, it, vi } from "vitest"

import { mockFetch, type RecordedCall } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"

import { SuppliersScreen } from "./suppliers-screen"

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  vi.unstubAllGlobals()
})

const supplier = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`,
  name: `Proveedor ${n}`,
  contact_name: `Contacto ${n}`,
  email: `p${n}@example.com`,
  phone: `011-000${n}`,
  address: `Calle ${n} 100`,
  category: "Bebidas",
  tax_id: null,
  payment_terms: "30 días",
  website: null,
  notes: null,
  status: "active",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  ...extra,
})

const page = (items: unknown[], total = items.length, pageNumber = 1) => ({
  items,
  total,
  page: pageNumber,
  page_size: 20,
})

const listCalls = (calls: RecordedCall[]) =>
  calls.filter((c) => c.method === "GET" && c.path === "/api/v1/suppliers")
const query = (call: RecordedCall) => new URLSearchParams(call.search)
const last = <T,>(items: T[]) => items[items.length - 1]

it("muestra el estado de carga y luego la lista", async () => {
  mockFetch({ "GET /api/v1/suppliers": page([supplier(1), supplier(2)]) })
  renderWithProviders(<SuppliersScreen />)
  expect(await screen.findByRole("status", { name: "Cargando proveedores" })).toBeTruthy()
  expect(await screen.findByText("Proveedor 1")).toBeTruthy()
  expect(screen.getByText("Proveedor 2")).toBeTruthy()
  expect(screen.getByText("Contacto 1")).toBeTruthy()
  expect(screen.queryByRole("status", { name: "Cargando proveedores" })).toBeNull()
})

it("sin proveedores ni filtros invita a crear el primero", async () => {
  mockFetch({ "GET /api/v1/suppliers": page([]) })
  renderWithProviders(<SuppliersScreen />)
  expect(await screen.findByText("Todavía no hay proveedores")).toBeTruthy()
})

it("sin resultados con filtros lo dice y permite limpiarlos", async () => {
  const { calls } = mockFetch({
    "GET /api/v1/suppliers": (call: RecordedCall) =>
      query(call).get("status") === "inactive" ? { body: page([]) } : { body: page([supplier(1)]) },
  })
  const user = userEvent.setup()
  renderWithProviders(<SuppliersScreen />)
  await screen.findByText("Proveedor 1")
  await user.click(screen.getByRole("button", { name: /Filtros/ }))
  await user.selectOptions(screen.getByLabelText("Estado"), "inactive")
  expect(await screen.findByText("No hay proveedores con esos filtros")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Limpiar filtros" }))
  expect(await screen.findByText("Proveedor 1")).toBeTruthy()
  expect(query(last(listCalls(calls))).has("status")).toBe(false)
})

it("muestra el error con un botón para reintentar", async () => {
  let fail = true
  const { calls } = mockFetch({
    "GET /api/v1/suppliers": () =>
      fail ? { status: 500, body: { detail: "boom" } } : { body: page([supplier(1)]) },
  })
  const user = userEvent.setup()
  renderWithProviders(<SuppliersScreen />)
  const alert = await screen.findByRole("alert")
  expect(alert.textContent).toContain("Ocurrió un error inesperado")
  fail = false
  await user.click(within(alert).getByRole("button", { name: "Reintentar" }))
  expect(await screen.findByText("Proveedor 1")).toBeTruthy()
  expect(listCalls(calls)).toHaveLength(2)
})

it("la búsqueda envía q una sola vez tras el retardo y vuelve a la página 1", async () => {
  const { calls } = mockFetch({
    "GET /api/v1/suppliers": (call: RecordedCall) =>
      query(call).get("q") ? { body: page([supplier(7)]) } : { body: page([supplier(1)], 45) },
  })
  renderWithProviders(<SuppliersScreen />)
  await screen.findByText("Proveedor 1")
  fireEvent.click(screen.getByRole("button", { name: "Página siguiente" }))
  await waitFor(() => expect(query(last(listCalls(calls))).get("page")).toBe("2"))
  await screen.findByText("Proveedor 1")
  const before = listCalls(calls).length

  vi.useFakeTimers()
  const input = screen.getByRole("searchbox", { name: "Buscar proveedores" })
  fireEvent.change(input, { target: { value: "a" } })
  await act(async () => vi.advanceTimersByTime(200))
  fireEvent.change(input, { target: { value: "ab" } })
  await act(async () => vi.advanceTimersByTime(200))
  fireEvent.change(input, { target: { value: "abc" } })
  await act(async () => vi.advanceTimersByTime(299))
  expect(listCalls(calls)).toHaveLength(before)
  await act(async () => vi.advanceTimersByTime(1))
  vi.useRealTimers()

  expect(await screen.findByText("Proveedor 7")).toBeTruthy()
  const added = listCalls(calls).slice(before)
  expect(added).toHaveLength(1)
  expect(query(added[0]).get("q")).toBe("abc")
  expect(query(added[0]).get("page")).toBe("1")
})

it("el filtro de estado y el de categoría llegan como parámetros", async () => {
  const { calls } = mockFetch({ "GET /api/v1/suppliers": page([supplier(1)]) })
  const user = userEvent.setup()
  renderWithProviders(<SuppliersScreen />)
  await screen.findByText("Proveedor 1")
  expect(query(listCalls(calls)[0]).get("page_size")).toBe("20")
  await user.click(screen.getByRole("button", { name: /Filtros/ }))
  await user.selectOptions(screen.getByLabelText("Estado"), "active")
  await waitFor(() => expect(query(last(listCalls(calls))).get("status")).toBe("active"))
  await user.type(screen.getByLabelText("Categoría"), "Bebidas")
  await waitFor(() => expect(query(last(listCalls(calls))).get("category")).toBe("Bebidas"))
  expect(query(last(listCalls(calls))).get("status")).toBe("active")
})

it("cambiar de página consulta la página pedida", async () => {
  const { calls } = mockFetch({
    "GET /api/v1/suppliers": (call: RecordedCall) => {
      const n = Number(query(call).get("page") ?? "1")
      return { body: page([supplier(n)], 45, n) }
    },
  })
  const user = userEvent.setup()
  renderWithProviders(<SuppliersScreen />)
  await screen.findByText("Proveedor 1")
  expect(screen.getByText("Página 1 de 3")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Página siguiente" }))
  expect(await screen.findByText("Proveedor 2")).toBeTruthy()
  expect(query(last(listCalls(calls))).get("page")).toBe("2")
  expect(screen.getByText("Página 2 de 3")).toBeTruthy()
})

it("el alta envía POST con los campos y refresca la lista", async () => {
  let created = false
  const { calls } = mockFetch({
    "GET /api/v1/suppliers": () => ({ body: page(created ? [supplier(1), supplier(9)] : [supplier(1)]) }),
    "POST /api/v1/suppliers": () => {
      created = true
      return { status: 201, body: supplier(9) }
    },
  })
  const user = userEvent.setup()
  renderWithProviders(<SuppliersScreen />)
  await screen.findByText("Proveedor 1")
  await user.click(screen.getByRole("button", { name: "Nuevo proveedor" }))
  const dialog = await screen.findByRole("dialog", { name: "Nuevo proveedor" })
  await user.type(within(dialog).getByLabelText(/Nombre de la empresa/), "  Proveedor 9 ")
  await user.type(within(dialog).getByLabelText("Email"), "p9@example.com")
  await user.type(within(dialog).getByLabelText("CUIT"), "20-12345678-6")
  await user.click(within(dialog).getByRole("button", { name: "Crear proveedor" }))

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  const post = calls.find((c) => c.method === "POST")
  expect(post?.body).toEqual({
    name: "Proveedor 9",
    contact_name: null,
    email: "p9@example.com",
    phone: null,
    address: null,
    category: null,
    tax_id: "20-12345678-6",
    payment_terms: null,
    website: null,
    notes: null,
    status: "active",
  })
  expect(await screen.findByText("Proveedor 9")).toBeTruthy()
  expect(listCalls(calls).length).toBeGreaterThanOrEqual(2)
})

it("el nombre es obligatorio y no se llama a la API sin él", async () => {
  const { calls } = mockFetch({ "GET /api/v1/suppliers": page([supplier(1)]) })
  const user = userEvent.setup()
  renderWithProviders(<SuppliersScreen />)
  await screen.findByText("Proveedor 1")
  await user.click(screen.getByRole("button", { name: "Nuevo proveedor" }))
  const dialog = await screen.findByRole("dialog")
  await user.click(within(dialog).getByRole("button", { name: "Crear proveedor" }))
  expect(within(dialog).getByText("Ingresá el nombre del proveedor.")).toBeTruthy()
  expect(calls.some((c) => c.method === "POST")).toBe(false)
})

it("un 409 supplier_tax_id_taken se muestra en español y no cierra el formulario", async () => {
  const { calls } = mockFetch({
    "GET /api/v1/suppliers": page([supplier(1)]),
    "POST /api/v1/suppliers": { status: 409, body: { detail: "supplier_tax_id_taken" } },
  })
  const user = userEvent.setup()
  renderWithProviders(<SuppliersScreen />)
  await screen.findByText("Proveedor 1")
  await user.click(screen.getByRole("button", { name: "Nuevo proveedor" }))
  const dialog = await screen.findByRole("dialog")
  await user.type(within(dialog).getByLabelText(/Nombre de la empresa/), "Repetido")
  await user.type(within(dialog).getByLabelText("CUIT"), "20-12345678-6")
  await user.click(within(dialog).getByRole("button", { name: "Crear proveedor" }))

  expect((await within(dialog).findByRole("alert")).textContent).toContain("Ya existe un proveedor con ese CUIT.")
  expect(screen.getByRole("dialog")).toBeTruthy()
  expect((within(dialog).getByLabelText(/Nombre de la empresa/) as HTMLInputElement).value).toBe("Repetido")
  expect(within(dialog).getByRole("button", { name: "Crear proveedor" }).hasAttribute("disabled")).toBe(false)
  expect(calls.filter((c) => c.method === "POST")).toHaveLength(1)
})

it("deshabilita el envío mientras la mutación está en curso", async () => {
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  const { calls } = mockFetch({
    "GET /api/v1/suppliers": page([supplier(1)]),
    "POST /api/v1/suppliers": async () => {
      await gate
      return { status: 201, body: supplier(9) }
    },
  })
  const user = userEvent.setup()
  renderWithProviders(<SuppliersScreen />)
  await screen.findByText("Proveedor 1")
  await user.click(screen.getByRole("button", { name: "Nuevo proveedor" }))
  const dialog = await screen.findByRole("dialog")
  await user.type(within(dialog).getByLabelText(/Nombre de la empresa/), "Nuevo")
  const submit = within(dialog).getByRole("button", { name: "Crear proveedor" })
  await user.click(submit)
  await waitFor(() => expect(submit.hasAttribute("disabled")).toBe(true))
  await user.click(submit)
  release()
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(calls.filter((c) => c.method === "POST")).toHaveLength(1)
})

it("la edición envía solo los campos cambiados", async () => {
  const { calls } = mockFetch({
    "GET /api/v1/suppliers": page([supplier(1)]),
    "PATCH /api/v1/suppliers/00000000-0000-0000-0000-000000000001": { body: supplier(1, { phone: "011-9999" }) },
  })
  const user = userEvent.setup()
  renderWithProviders(<SuppliersScreen />)
  await screen.findByText("Proveedor 1")
  await user.click(screen.getByRole("button", { name: "Acciones de Proveedor 1" }))
  await user.click(await screen.findByRole("menuitem", { name: /Editar/ }))
  const dialog = await screen.findByRole("dialog", { name: "Editar proveedor" })
  const phone = within(dialog).getByLabelText("Teléfono")
  await user.clear(phone)
  await user.type(phone, "011-9999")
  const notes = within(dialog).getByLabelText("Notas adicionales")
  await user.type(notes, "x")
  await user.clear(notes) // vuelve al valor original (vacío): no cuenta como cambio
  await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  const patch = calls.filter((c) => c.method === "PATCH")
  expect(patch).toHaveLength(1)
  expect(patch[0].body).toEqual({ phone: "011-9999" })
})

it("vaciar un campo opcional en la edición lo envía como null y sin cambios no llama", async () => {
  const { calls } = mockFetch({
    "GET /api/v1/suppliers": page([supplier(1)]),
    "PATCH /api/v1/suppliers/00000000-0000-0000-0000-000000000001": { body: supplier(1, { address: null }) },
  })
  const user = userEvent.setup()
  renderWithProviders(<SuppliersScreen />)
  await screen.findByText("Proveedor 1")
  await user.click(screen.getByRole("button", { name: "Acciones de Proveedor 1" }))
  await user.click(await screen.findByRole("menuitem", { name: /Editar/ }))
  let dialog = await screen.findByRole("dialog")
  await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(calls.some((c) => c.method === "PATCH")).toBe(false)

  await user.click(screen.getByRole("button", { name: "Acciones de Proveedor 1" }))
  await user.click(await screen.findByRole("menuitem", { name: /Editar/ }))
  dialog = await screen.findByRole("dialog")
  await user.clear(within(dialog).getByLabelText("Dirección"))
  await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
  await waitFor(() => expect(calls.some((c) => c.method === "PATCH")).toBe(true))
  expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ address: null })
})

it("el borrado pide confirmación, llama DELETE y refresca", async () => {
  let deleted = false
  const { calls } = mockFetch({
    "GET /api/v1/suppliers": () => ({ body: page(deleted ? [] : [supplier(1)]) }),
    "DELETE /api/v1/suppliers/00000000-0000-0000-0000-000000000001": () => {
      deleted = true
      return { status: 204 }
    },
  })
  const user = userEvent.setup()
  renderWithProviders(<SuppliersScreen />)
  await screen.findByText("Proveedor 1")
  await user.click(screen.getByRole("button", { name: "Acciones de Proveedor 1" }))
  await user.click(await screen.findByRole("menuitem", { name: /Eliminar/ }))
  const dialog = await screen.findByRole("alertdialog")
  expect(dialog.textContent).toContain("Proveedor 1")
  expect(calls.some((c) => c.method === "DELETE")).toBe(false)
  await user.click(within(dialog).getByRole("button", { name: "Eliminar" }))
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
  expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(1)
  expect(await screen.findByText("Todavía no hay proveedores")).toBeTruthy()
})

it("cancelar la confirmación no borra", async () => {
  const { calls } = mockFetch({ "GET /api/v1/suppliers": page([supplier(1)]) })
  const user = userEvent.setup()
  renderWithProviders(<SuppliersScreen />)
  await screen.findByText("Proveedor 1")
  await user.click(screen.getByRole("button", { name: "Acciones de Proveedor 1" }))
  await user.click(await screen.findByRole("menuitem", { name: /Eliminar/ }))
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancelar" }))
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
  expect(calls.some((c) => c.method === "DELETE")).toBe(false)
})

it("un 409 supplier_in_use muestra su mensaje al borrar", async () => {
  mockFetch({
    "GET /api/v1/suppliers": page([supplier(1)]),
    "DELETE /api/v1/suppliers/00000000-0000-0000-0000-000000000001": {
      status: 409,
      body: { detail: "supplier_in_use" },
    },
  })
  const user = userEvent.setup()
  renderWithProviders(<SuppliersScreen />)
  await screen.findByText("Proveedor 1")
  await user.click(screen.getByRole("button", { name: "Acciones de Proveedor 1" }))
  await user.click(await screen.findByRole("menuitem", { name: /Eliminar/ }))
  const dialog = await screen.findByRole("alertdialog")
  await user.click(within(dialog).getByRole("button", { name: "Eliminar" }))
  expect((await within(dialog).findByRole("alert")).textContent).toContain(
    "El proveedor tiene productos: cambialos de proveedor antes de borrarlo.",
  )
  expect(screen.getByRole("alertdialog")).toBeTruthy()
})

it("no muestra calificación ni datos de ejemplo", async () => {
  mockFetch({ "GET /api/v1/suppliers": page([supplier(1)]) })
  renderWithProviders(<SuppliersScreen />)
  await screen.findByText("Proveedor 1")
  const text = document.body.textContent ?? ""
  for (const sample of [
    "Dell", "Logitech", "Rating", "Última orden", "Órdenes de compra", "Órdenes este mes",
    "Productos suministrados", "Valor total órdenes", "★",
  ]) {
    expect(text).not.toContain(sample)
  }
  expect(screen.queryByRole("tab")).toBeNull()
})

it("borrar el único elemento de la última página vuelve a una página válida", async () => {
  const all = Array.from({ length: 21 }, (_, i) => supplier(i + 1))
  const removed = new Set<string>()
  const { calls } = mockFetch({
    "GET /api/v1/suppliers": (call: RecordedCall) => {
      const n = Number(query(call).get("page") ?? "1")
      const rest = all.filter((s) => !removed.has(s.id))
      return { body: page(rest.slice((n - 1) * 20, n * 20), rest.length, n) }
    },
    "DELETE /api/v1/suppliers/00000000-0000-0000-0000-000000000021": () => {
      removed.add("00000000-0000-0000-0000-000000000021")
      return { status: 204 }
    },
  })
  const user = userEvent.setup()
  renderWithProviders(<SuppliersScreen />)
  await screen.findByText("Proveedor 1")
  await user.click(screen.getByRole("button", { name: "Página siguiente" }))
  await screen.findByText("Proveedor 21")
  await user.click(screen.getByRole("button", { name: "Acciones de Proveedor 21" }))
  await user.click(await screen.findByRole("menuitem", { name: /Eliminar/ }))
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Eliminar" }))

  expect(await screen.findByText("Proveedor 20")).toBeTruthy()
  expect(screen.queryByText("Todavía no hay proveedores")).toBeNull()
  expect(query(last(listCalls(calls))).get("page")).toBe("1")
  expect(screen.getByText("Proveedor 1")).toBeTruthy()
  // Con 20 filas hay una sola página: la paginación es coherente.
  expect(screen.getByText("Página 1 de 1")).toBeTruthy()
})
