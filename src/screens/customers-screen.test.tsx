// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, it, vi } from "vitest"

import { mockFetch, type RecordedCall } from "@/test/fetch-mock"
import { renderWithProviders, testMe } from "@/test/render"

import { CustomersScreen } from "./customers-screen"

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  vi.unstubAllGlobals()
})

const customer = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`,
  name: `Cliente ${n}`,
  email: `c${n}@example.com`,
  phone: `011-000${n}`,
  address: `Calle ${n} 100`,
  city: "Rosario",
  postal_code: "2000",
  doc_type: null,
  doc_number: null,
  iva_condition: "consumidor_final",
  category: "Regular",
  credit_limit: "0.00",
  payment_terms: "Contado",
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

const LIST = "GET /api/v1/customers"
const listCalls = (calls: RecordedCall[]) =>
  calls.filter((c) => c.method === "GET" && c.path === "/api/v1/customers")
const query = (call: RecordedCall) => new URLSearchParams(call.search)
const last = <T,>(items: T[]) => items[items.length - 1]
const ID1 = "00000000-0000-0000-0000-000000000001"

const cashierMe = { ...testMe, role: "cashier" as const, permissions: ["catalog.read", "sales.create", "cash.own"] as typeof testMe.permissions }

it("muestra el estado de carga y luego la lista", async () => {
  mockFetch({ [LIST]: page([customer(1), customer(2)]) })
  renderWithProviders(<CustomersScreen />)
  expect(await screen.findByRole("status", { name: "Cargando clientes" })).toBeTruthy()
  expect(await screen.findByText("Cliente 1")).toBeTruthy()
  expect(screen.getByText("Cliente 2")).toBeTruthy()
  expect(screen.getByText("c1@example.com")).toBeTruthy()
  expect(screen.queryByRole("status", { name: "Cargando clientes" })).toBeNull()
})

it("muestra la condición IVA y el documento formateado de cada cliente", async () => {
  mockFetch({
    [LIST]: page([
      customer(1, { iva_condition: "responsable_inscripto", doc_type: "cuit", doc_number: "20123456786" }),
      customer(2, { iva_condition: "monotributo", doc_type: "dni", doc_number: "12345678" }),
    ]),
  })
  renderWithProviders(<CustomersScreen />)
  await screen.findByText("Cliente 1")
  expect(screen.getByText("Responsable inscripto")).toBeTruthy()
  expect(screen.getByText("Monotributista")).toBeTruthy()
  expect(screen.getByText("CUIT 20-12345678-6")).toBeTruthy()
  expect(screen.getByText("DNI 12345678")).toBeTruthy()
})

it("sin clientes ni filtros invita a crear el primero", async () => {
  mockFetch({ [LIST]: page([]) })
  renderWithProviders(<CustomersScreen />)
  expect(await screen.findByText("Todavía no hay clientes")).toBeTruthy()
})

it("sin resultados con filtros lo dice y permite limpiarlos sin mostrar un vacío falso", async () => {
  const { calls } = mockFetch({
    [LIST]: (call: RecordedCall) =>
      query(call).get("status") === "inactive" ? { body: page([]) } : { body: page([customer(1)]) },
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  await screen.findByText("Cliente 1")
  await user.click(screen.getByRole("button", { name: /Filtros/ }))
  await user.selectOptions(screen.getByLabelText("Estado"), "inactive")
  expect(await screen.findByText("No hay clientes con esos filtros")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Limpiar filtros" }))
  expect(await screen.findByText("Cliente 1")).toBeTruthy()
  expect(query(last(listCalls(calls))).has("status")).toBe(false)
})

it("limpiar la búsqueda no muestra un instante 'sin resultados con filtros'", async () => {
  mockFetch({
    [LIST]: (call: RecordedCall) =>
      query(call).get("q") ? { body: page([]) } : { body: page([customer(1)]) },
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  await screen.findByText("Cliente 1")
  await user.type(screen.getByRole("searchbox", { name: "Buscar clientes" }), "zzz")
  await screen.findByText("No hay clientes con esos filtros")
  await user.click(screen.getByRole("button", { name: "Limpiar filtros" }))
  // Tras limpiar, el aviso desaparece de inmediato (el valor retardado no lo retiene).
  expect(screen.queryByText("No hay clientes con esos filtros")).toBeNull()
  expect(await screen.findByText("Cliente 1")).toBeTruthy()
})

it("muestra el error con un botón para reintentar", async () => {
  let fail = true
  const { calls } = mockFetch({
    [LIST]: () => (fail ? { status: 500, body: { detail: "boom" } } : { body: page([customer(1)]) }),
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  const alert = await screen.findByRole("alert")
  expect(alert.textContent).toContain("Ocurrió un error inesperado")
  fail = false
  await user.click(within(alert).getByRole("button", { name: "Reintentar" }))
  expect(await screen.findByText("Cliente 1")).toBeTruthy()
  expect(listCalls(calls)).toHaveLength(2)
})

it("la búsqueda envía q una sola vez tras el retardo y vuelve a la página 1", async () => {
  const { calls } = mockFetch({
    [LIST]: (call: RecordedCall) =>
      query(call).get("q") ? { body: page([customer(7)]) } : { body: page([customer(1)], 45) },
  })
  renderWithProviders(<CustomersScreen />)
  await screen.findByText("Cliente 1")
  fireEvent.click(screen.getByRole("button", { name: "Página siguiente" }))
  await waitFor(() => expect(query(last(listCalls(calls))).get("page")).toBe("2"))
  await screen.findByText("Cliente 1")
  const before = listCalls(calls).length

  vi.useFakeTimers()
  const input = screen.getByRole("searchbox", { name: "Buscar clientes" })
  fireEvent.change(input, { target: { value: "a" } })
  await act(async () => vi.advanceTimersByTime(200))
  fireEvent.change(input, { target: { value: "ab" } })
  await act(async () => vi.advanceTimersByTime(200))
  fireEvent.change(input, { target: { value: "abc" } })
  await act(async () => vi.advanceTimersByTime(299))
  expect(listCalls(calls)).toHaveLength(before)
  await act(async () => vi.advanceTimersByTime(1))
  // La respuesta se notifica con un timeout de react-query: con timers simulados hay que dejarlo correr.
  await act(async () => vi.advanceTimersByTimeAsync(50))
  vi.useRealTimers()

  expect(await screen.findByText("Cliente 7")).toBeTruthy()
  const added = listCalls(calls).slice(before)
  expect(added).toHaveLength(1)
  expect(query(added[0]).get("q")).toBe("abc")
  expect(query(added[0]).get("page")).toBe("1")
})

it("el placeholder de búsqueda describe lo que busca la API (nombre, email y documento)", async () => {
  mockFetch({ [LIST]: page([customer(1)]) })
  renderWithProviders(<CustomersScreen />)
  const input = await screen.findByRole("searchbox", { name: "Buscar clientes" })
  expect(input.getAttribute("placeholder")).toBe("Buscar por nombre, email o documento...")
})

it("los filtros de condición IVA, categoría y estado llegan como parámetros", async () => {
  const { calls } = mockFetch({ [LIST]: page([customer(1)]) })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  await screen.findByText("Cliente 1")
  expect(query(listCalls(calls)[0]).get("page_size")).toBe("20")
  await user.click(screen.getByRole("button", { name: /Filtros/ }))
  await user.selectOptions(screen.getByLabelText("Estado"), "active")
  await waitFor(() => expect(query(last(listCalls(calls))).get("status")).toBe("active"))
  await user.selectOptions(screen.getByLabelText("Condición IVA"), "monotributo")
  await waitFor(() => expect(query(last(listCalls(calls))).get("iva_condition")).toBe("monotributo"))
  await user.selectOptions(screen.getByLabelText("Categoría"), "VIP")
  await waitFor(() => expect(query(last(listCalls(calls))).get("category")).toBe("VIP"))
  const finalQuery = query(last(listCalls(calls)))
  expect(finalQuery.get("status")).toBe("active")
  expect(finalQuery.get("iva_condition")).toBe("monotributo")
})

it("cambiar de página consulta la página pedida", async () => {
  const { calls } = mockFetch({
    [LIST]: (call: RecordedCall) => {
      const n = Number(query(call).get("page") ?? "1")
      return { body: page([customer(n)], 45, n) }
    },
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  await screen.findByText("Cliente 1")
  expect(screen.getByText("Página 1 de 3")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Página siguiente" }))
  expect(await screen.findByText("Cliente 2")).toBeTruthy()
  expect(query(last(listCalls(calls))).get("page")).toBe("2")
  expect(screen.getByText("Página 2 de 3")).toBeTruthy()
})

it("el selector de condición IVA ofrece las cuatro condiciones", async () => {
  mockFetch({ [LIST]: page([customer(1)]) })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  await screen.findByText("Cliente 1")
  await user.click(screen.getByRole("button", { name: "Nuevo cliente" }))
  const dialog = await screen.findByRole("dialog", { name: "Nuevo cliente" })
  const select = within(dialog).getByLabelText("Condición IVA") as HTMLSelectElement
  expect(Array.from(select.options).map((o) => [o.value, o.textContent])).toEqual([
    ["consumidor_final", "Consumidor final"],
    ["responsable_inscripto", "Responsable inscripto"],
    ["monotributo", "Monotributista"],
    ["exento", "Exento"],
  ])
  expect(select.value).toBe("consumidor_final")
  expect(within(dialog).queryByText(/Tipo de cliente/)).toBeNull()
})

const openCreate = async (user: ReturnType<typeof userEvent.setup>) => {
  await screen.findByText("Cliente 1")
  await user.click(screen.getByRole("button", { name: "Nuevo cliente" }))
  return screen.findByRole("dialog", { name: "Nuevo cliente" })
}

it("el alta de un consumidor final sin documento envía POST con los campos normalizados", async () => {
  let created = false
  const { calls } = mockFetch({
    [LIST]: () => ({ body: page(created ? [customer(1), customer(9)] : [customer(1)]) }),
    "POST /api/v1/customers": () => {
      created = true
      return { status: 201, body: customer(9) }
    },
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  const dialog = await openCreate(user)
  await user.type(within(dialog).getByLabelText(/Nombre/), "  Cliente 9 ")
  await user.type(within(dialog).getByLabelText("Email"), "c9@example.com")
  await user.click(within(dialog).getByRole("button", { name: "Crear cliente" }))

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(calls.find((c) => c.method === "POST")?.body).toEqual({
    name: "Cliente 9",
    email: "c9@example.com",
    phone: null,
    address: null,
    city: null,
    postal_code: null,
    doc_type: null,
    doc_number: null,
    iva_condition: "consumidor_final",
    category: "Nuevo",
    credit_limit: "0.00",
    payment_terms: null,
    notes: null,
    status: "active",
  })
  expect(await screen.findByText("Cliente 9")).toBeTruthy()
  expect(listCalls(calls).length).toBeGreaterThanOrEqual(2)
})

it("el alta de un responsable inscripto con CUIT envía el tipo y el número", async () => {
  const { calls } = mockFetch({
    [LIST]: page([customer(1)]),
    "POST /api/v1/customers": { status: 201, body: customer(9) },
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  const dialog = await openCreate(user)
  await user.type(within(dialog).getByLabelText(/Nombre/), "Empresa SA")
  await user.selectOptions(within(dialog).getByLabelText("Condición IVA"), "responsable_inscripto")
  await user.selectOptions(within(dialog).getByLabelText("Tipo de documento"), "cuit")
  await user.type(within(dialog).getByLabelText("Número de documento"), "20-12345678-6")
  await user.click(within(dialog).getByRole("button", { name: "Crear cliente" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  const body = calls.find((c) => c.method === "POST")?.body as Record<string, unknown>
  expect(body.iva_condition).toBe("responsable_inscripto")
  expect(body.doc_type).toBe("cuit")
  expect(body.doc_number).toBe("20-12345678-6")
})

it("el alta de un monotributista y de un exento se envía con su condición", async () => {
  const { calls } = mockFetch({
    [LIST]: page([customer(1)]),
    "POST /api/v1/customers": { status: 201, body: customer(9) },
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  for (const condition of ["monotributo", "exento"]) {
    const dialog = await openCreate(user)
    await user.type(within(dialog).getByLabelText(/Nombre/), `Cliente ${condition}`)
    await user.selectOptions(within(dialog).getByLabelText("Condición IVA"), condition)
    await user.click(within(dialog).getByRole("button", { name: "Crear cliente" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  }
  const posts = calls.filter((c) => c.method === "POST").map((c) => (c.body as Record<string, unknown>).iva_condition)
  expect(posts).toEqual(["monotributo", "exento"])
})

it("el nombre es obligatorio y no se llama a la API sin él", async () => {
  const { calls } = mockFetch({ [LIST]: page([customer(1)]) })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  const dialog = await openCreate(user)
  await user.click(within(dialog).getByRole("button", { name: "Crear cliente" }))
  expect(within(dialog).getByText("Ingresá el nombre del cliente.")).toBeTruthy()
  expect(calls.some((c) => c.method === "POST")).toBe(false)
})

it("responsable inscripto sin CUIT marca el campo del documento y no envía", async () => {
  const { calls } = mockFetch({ [LIST]: page([customer(1)]) })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  const dialog = await openCreate(user)
  await user.type(within(dialog).getByLabelText(/Nombre/), "Empresa SA")
  await user.selectOptions(within(dialog).getByLabelText("Condición IVA"), "responsable_inscripto")
  await user.click(within(dialog).getByRole("button", { name: "Crear cliente" }))

  const number = within(dialog).getByLabelText("Número de documento")
  expect(number.getAttribute("aria-invalid")).toBe("true")
  expect(within(dialog).getByText("La condición frente al IVA elegida exige un CUIT.")).toBeTruthy()
  expect(calls.some((c) => c.method === "POST")).toBe(false)

  // Con tipo DNI sigue sin servir: debe ser CUIT.
  await user.selectOptions(within(dialog).getByLabelText("Tipo de documento"), "dni")
  await user.type(number, "12345678")
  await user.click(within(dialog).getByRole("button", { name: "Crear cliente" }))
  expect(within(dialog).getByText("La condición frente al IVA elegida exige un CUIT.")).toBeTruthy()
  expect(calls.some((c) => c.method === "POST")).toBe(false)
})

it("tipo y número de documento van juntos", async () => {
  const { calls } = mockFetch({ [LIST]: page([customer(1)]) })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  const dialog = await openCreate(user)
  await user.type(within(dialog).getByLabelText(/Nombre/), "Pedro")
  await user.selectOptions(within(dialog).getByLabelText("Tipo de documento"), "dni")
  await user.click(within(dialog).getByRole("button", { name: "Crear cliente" }))
  expect(within(dialog).getByText("Completá el tipo y el número de documento.")).toBeTruthy()
  expect(within(dialog).getByLabelText("Número de documento").getAttribute("aria-invalid")).toBe("true")
  expect(calls.some((c) => c.method === "POST")).toBe(false)
})

it("un 409 customer_document_taken se muestra junto al campo sin cerrar ni perder lo escrito", async () => {
  const { calls } = mockFetch({
    [LIST]: page([customer(1)]),
    "POST /api/v1/customers": { status: 409, body: { detail: "customer_document_taken" } },
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  const dialog = await openCreate(user)
  await user.type(within(dialog).getByLabelText(/Nombre/), "Repetido")
  await user.selectOptions(within(dialog).getByLabelText("Tipo de documento"), "dni")
  await user.type(within(dialog).getByLabelText("Número de documento"), "12345678")
  await user.click(within(dialog).getByRole("button", { name: "Crear cliente" }))

  const message = await within(dialog).findByText("Ya existe un cliente con ese documento.")
  const number = within(dialog).getByLabelText("Número de documento") as HTMLInputElement
  expect(number.getAttribute("aria-invalid")).toBe("true")
  expect(number.getAttribute("aria-describedby")).toBe(message.id)
  expect(screen.getByRole("dialog")).toBeTruthy()
  expect((within(dialog).getByLabelText(/Nombre/) as HTMLInputElement).value).toBe("Repetido")
  expect(number.value).toBe("12345678")
  expect(within(dialog).getByRole("button", { name: "Crear cliente" }).hasAttribute("disabled")).toBe(false)
  expect(calls.filter((c) => c.method === "POST")).toHaveLength(1)
})

it.each([
  ["invalid_cuit", "El CUIT no es válido.", "cuit"],
  ["invalid_dni", "El DNI no es válido.", "dni"],
])("un 422 %s se muestra en español junto al campo del documento", async (code, text, docType) => {
  mockFetch({
    [LIST]: page([customer(1)]),
    "POST /api/v1/customers": { status: 422, body: { detail: code } },
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  const dialog = await openCreate(user)
  await user.type(within(dialog).getByLabelText(/Nombre/), "Malo")
  await user.selectOptions(within(dialog).getByLabelText("Tipo de documento"), docType)
  await user.type(within(dialog).getByLabelText("Número de documento"), "123")
  await user.click(within(dialog).getByRole("button", { name: "Crear cliente" }))
  const message = await within(dialog).findByText(text)
  expect(within(dialog).getByLabelText("Número de documento").getAttribute("aria-describedby")).toBe(message.id)
  expect(screen.getByRole("dialog")).toBeTruthy()
  expect((within(dialog).getByLabelText(/Nombre/) as HTMLInputElement).value).toBe("Malo")
})

it("un error del servidor que no es del documento se muestra arriba del formulario", async () => {
  mockFetch({
    [LIST]: page([customer(1)]),
    "POST /api/v1/customers": { status: 500, body: { detail: "boom" } },
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  const dialog = await openCreate(user)
  await user.type(within(dialog).getByLabelText(/Nombre/), "Ana")
  await user.click(within(dialog).getByRole("button", { name: "Crear cliente" }))
  expect((await within(dialog).findByRole("alert")).textContent).toContain("Ocurrió un error inesperado")
  expect(within(dialog).getByLabelText("Número de documento").getAttribute("aria-invalid")).toBeNull()
})

it("la edición envía solo los campos cambiados", async () => {
  const { calls } = mockFetch({
    [LIST]: page([customer(1)]),
    [`PATCH /api/v1/customers/${ID1}`]: { body: customer(1, { phone: "011-9999" }) },
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  await screen.findByText("Cliente 1")
  await user.click(screen.getByRole("button", { name: "Acciones de Cliente 1" }))
  await user.click(await screen.findByRole("menuitem", { name: /Editar/ }))
  const dialog = await screen.findByRole("dialog", { name: "Editar cliente" })
  const phone = within(dialog).getByLabelText("Teléfono")
  await user.clear(phone)
  await user.type(phone, "011-9999")
  const notes = within(dialog).getByLabelText("Notas")
  await user.type(notes, "x")
  await user.clear(notes)
  await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  const patch = calls.filter((c) => c.method === "PATCH")
  expect(patch).toHaveLength(1)
  expect(patch[0].body).toEqual({ phone: "011-9999" })
})

it("editar la condición IVA de un cliente con CUIT guardado envía solo la condición", async () => {
  const stored = customer(1, { doc_type: "cuit", doc_number: "20123456786" })
  const { calls } = mockFetch({
    [LIST]: page([stored]),
    [`PATCH /api/v1/customers/${ID1}`]: { body: stored },
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  await screen.findByText("Cliente 1")
  await user.click(screen.getByRole("button", { name: "Acciones de Cliente 1" }))
  await user.click(await screen.findByRole("menuitem", { name: /Editar/ }))
  const dialog = await screen.findByRole("dialog")
  expect((within(dialog).getByLabelText("Número de documento") as HTMLInputElement).value).toBe("20123456786")
  await user.selectOptions(within(dialog).getByLabelText("Condición IVA"), "responsable_inscripto")
  await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
  await waitFor(() => expect(calls.some((c) => c.method === "PATCH")).toBe(true))
  expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ iva_condition: "responsable_inscripto" })
})

it("vaciar un campo opcional lo envía como null y vaciar el documento envía ambos null; sin cambios no llama", async () => {
  const stored = customer(1, { doc_type: "dni", doc_number: "12345678" })
  const { calls } = mockFetch({
    [LIST]: page([stored]),
    [`PATCH /api/v1/customers/${ID1}`]: { body: customer(1) },
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  await screen.findByText("Cliente 1")
  await user.click(screen.getByRole("button", { name: "Acciones de Cliente 1" }))
  await user.click(await screen.findByRole("menuitem", { name: /Editar/ }))
  let dialog = await screen.findByRole("dialog")
  await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(calls.some((c) => c.method === "PATCH")).toBe(false)

  await user.click(screen.getByRole("button", { name: "Acciones de Cliente 1" }))
  await user.click(await screen.findByRole("menuitem", { name: /Editar/ }))
  dialog = await screen.findByRole("dialog")
  await user.clear(within(dialog).getByLabelText("Dirección"))
  await user.selectOptions(within(dialog).getByLabelText("Tipo de documento"), "")
  await user.clear(within(dialog).getByLabelText("Número de documento"))
  await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
  await waitFor(() => expect(calls.some((c) => c.method === "PATCH")).toBe(true))
  expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({
    address: null,
    doc_type: null,
    doc_number: null,
  })
})

it("el borrado pide confirmación, llama DELETE y refresca", async () => {
  let deleted = false
  const { calls } = mockFetch({
    [LIST]: () => ({ body: page(deleted ? [] : [customer(1)]) }),
    [`DELETE /api/v1/customers/${ID1}`]: () => {
      deleted = true
      return { status: 204 }
    },
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  await screen.findByText("Cliente 1")
  await user.click(screen.getByRole("button", { name: "Acciones de Cliente 1" }))
  await user.click(await screen.findByRole("menuitem", { name: /Eliminar/ }))
  const dialog = await screen.findByRole("alertdialog")
  expect(dialog.textContent).toContain("Cliente 1")
  expect(calls.some((c) => c.method === "DELETE")).toBe(false)
  await user.click(within(dialog).getByRole("button", { name: "Eliminar" }))
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
  expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(1)
  expect(await screen.findByText("Todavía no hay clientes")).toBeTruthy()
})

it("cancelar la confirmación no borra", async () => {
  const { calls } = mockFetch({ [LIST]: page([customer(1)]) })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  await screen.findByText("Cliente 1")
  await user.click(screen.getByRole("button", { name: "Acciones de Cliente 1" }))
  await user.click(await screen.findByRole("menuitem", { name: /Eliminar/ }))
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancelar" }))
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
  expect(calls.some((c) => c.method === "DELETE")).toBe(false)
})

it("un 404 customer_not_found al borrar muestra el mensaje y refresca la lista", async () => {
  const { calls } = mockFetch({
    [LIST]: page([customer(1)]),
    [`DELETE /api/v1/customers/${ID1}`]: { status: 404, body: { detail: "customer_not_found" } },
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  await screen.findByText("Cliente 1")
  await user.click(screen.getByRole("button", { name: "Acciones de Cliente 1" }))
  await user.click(await screen.findByRole("menuitem", { name: /Eliminar/ }))
  const dialog = await screen.findByRole("alertdialog")
  const before = listCalls(calls).length
  await user.click(within(dialog).getByRole("button", { name: "Eliminar" }))
  expect((await within(dialog).findByRole("alert")).textContent).toContain("El cliente no existe o fue eliminado.")
  await waitFor(() => expect(listCalls(calls).length).toBeGreaterThan(before))
})

it("un 404 customer_not_found al editar muestra el mensaje y refresca la lista", async () => {
  const { calls } = mockFetch({
    [LIST]: page([customer(1)]),
    [`PATCH /api/v1/customers/${ID1}`]: { status: 404, body: { detail: "customer_not_found" } },
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  await screen.findByText("Cliente 1")
  await user.click(screen.getByRole("button", { name: "Acciones de Cliente 1" }))
  await user.click(await screen.findByRole("menuitem", { name: /Editar/ }))
  const dialog = await screen.findByRole("dialog")
  const before = listCalls(calls).length
  await user.type(within(dialog).getByLabelText("Teléfono"), "9")
  await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
  expect((await within(dialog).findByRole("alert")).textContent).toContain("El cliente no existe o fue eliminado.")
  await waitFor(() => expect(listCalls(calls).length).toBeGreaterThan(before))
})

it("no muestra ventas, saldos ni datos de ejemplo", async () => {
  mockFetch({ [LIST]: page([customer(1)]) })
  renderWithProviders(<CustomersScreen />)
  await screen.findByText("Cliente 1")
  const text = document.body.textContent ?? ""
  for (const sample of [
    "Total compras", "Total de compras", "Saldo", "Última compra", "Cliente A", "Cliente B", "Cliente C",
    "Ventas", "Historial", "Ticket", "Tipo de cliente", "Exportar",
  ]) {
    expect(text).not.toContain(sample)
  }
  expect(screen.queryByRole("tab")).toBeNull()
})

it("el administrador ve las acciones de escritura", async () => {
  mockFetch({ [LIST]: page([customer(1)]) })
  renderWithProviders(<CustomersScreen />, { me: { ...testMe, role: "admin" } })
  await screen.findByText("Cliente 1")
  expect(screen.getByRole("button", { name: "Nuevo cliente" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Acciones de Cliente 1" })).toBeTruthy()
})

it("el cajero ve la lista y puede buscar pero no tiene acciones de escritura", async () => {
  const { calls } = mockFetch({ [LIST]: page([customer(1)]) })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />, { me: cashierMe })
  expect(await screen.findByText("Cliente 1")).toBeTruthy()
  expect(screen.getByRole("searchbox", { name: "Buscar clientes" })).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Nuevo cliente" })).toBeNull()
  expect(screen.queryByRole("button", { name: /Acciones de/ })).toBeNull()
  expect(screen.queryByText("Acciones")).toBeNull()
  await user.type(screen.getByRole("searchbox", { name: "Buscar clientes" }), "ana")
  await waitFor(() => expect(query(last(listCalls(calls))).get("q")).toBe("ana"))
  expect(calls.every((c) => c.method === "GET")).toBe(true)
})

it("sin clientes el cajero no ve la invitación a crear el primero", async () => {
  mockFetch({ [LIST]: page([]) })
  renderWithProviders(<CustomersScreen />, { me: cashierMe })
  expect(await screen.findByText("Todavía no hay clientes")).toBeTruthy()
  expect(screen.queryByText(/Nuevo cliente/)).toBeNull()
})

it("borrar el único elemento de la última página vuelve a una página válida", async () => {
  const all = Array.from({ length: 21 }, (_, i) => customer(i + 1))
  const removed = new Set<string>()
  const { calls } = mockFetch({
    [LIST]: (call: RecordedCall) => {
      const n = Number(query(call).get("page") ?? "1")
      const rest = all.filter((s) => !removed.has(s.id))
      return { body: page(rest.slice((n - 1) * 20, n * 20), rest.length, n) }
    },
    "DELETE /api/v1/customers/00000000-0000-0000-0000-000000000021": () => {
      removed.add("00000000-0000-0000-0000-000000000021")
      return { status: 204 }
    },
  })
  const user = userEvent.setup()
  renderWithProviders(<CustomersScreen />)
  await screen.findByText("Cliente 1")
  await user.click(screen.getByRole("button", { name: "Página siguiente" }))
  await screen.findByText("Cliente 21")
  await user.click(screen.getByRole("button", { name: "Acciones de Cliente 21" }))
  await user.click(await screen.findByRole("menuitem", { name: /Eliminar/ }))
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Eliminar" }))

  expect(await screen.findByText("Cliente 20")).toBeTruthy()
  expect(screen.queryByText("Todavía no hay clientes")).toBeNull()
  expect(query(last(listCalls(calls))).get("page")).toBe("1")
  expect(screen.getByText("Página 1 de 1")).toBeTruthy()
})

it("una página vacía con total inconsistente no deja un skeleton eterno", async () => {
  // El backend devuelve página 1 vacía aunque total=5 (inconsistencia): no es "página fuera de rango".
  mockFetch({ [LIST]: page([], 5, 1) })
  renderWithProviders(<CustomersScreen />)
  expect(await screen.findByText("Todavía no hay clientes")).toBeTruthy()
  expect(screen.queryByRole("status", { name: "Cargando clientes" })).toBeNull()
})
