import { expect, test, type APIRequestContext, type Page } from "@playwright/test"

/**
 * Casos que no cubren los recorridos de Caja y de Compras: orden en dólares, edición de un borrador, cancelación
 * de una orden recibida en parte, filtro por estado, cambio de período en Reportes, y un cajero que solo ve la
 * Caja, cobra con pagos combinados y no puede anular. Usa su propio comercio (lo crea el workflow con la CLI).
 */

const OWNER = process.env.E2E_COBERTURA_EMAIL ?? "cobertura@ejemplo.com"
const CASHIER = "cajero.cobertura@ejemplo.com"
const PASSWORD = process.env.E2E_PASSWORD ?? "clave-e2e-1234"
const CSRF = { "X-Requested-By": "sistema-comercial" }

type Product = { id: string; stock_quantity: string; cost: string; sale_price: string }

async function apiToken(request: APIRequestContext, email: string): Promise<string> {
  const r = await request.post("/api/v1/auth/login", { data: { email, password: PASSWORD }, headers: CSRF })
  expect(r.ok(), await r.text()).toBeTruthy()
  return ((await r.json()) as { access_token: string }).access_token
}

async function post(request: APIRequestContext, token: string, path: string, data: object): Promise<{ id: string }> {
  const r = await request.post(path, { headers: { Authorization: `Bearer ${token}` }, data })
  expect(r.status(), await r.text()).toBe(201)
  return (await r.json()) as { id: string }
}

async function get<T>(request: APIRequestContext, token: string, path: string): Promise<T> {
  const r = await request.get(path, { headers: { Authorization: `Bearer ${token}` } })
  expect(r.ok(), await r.text()).toBeTruthy()
  return (await r.json()) as T
}

const TAXES = { markup_pct: "35", iva_pct: "21", ganancias_pct: "0", iibb_pct: "3.5", otros_pct: "0" }

async function login(page: Page, email: string): Promise<void> {
  await page.goto("/login")
  await page.getByLabel("Correo electrónico").fill(email)
  await page.getByLabel("Contraseña").fill(PASSWORD)
  await page.getByRole("button", { name: "Ingresar" }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

/** "2026-12-22" en hora argentina, como cortan los días los reportes. */
function argentinaDay(offsetDays = 0): string {
  const now = new Date(Date.now() + offsetDays * 86_400_000)
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(now)
}

test("compras en dólares, borrador editado, cancelación parcial, filtro y período de reportes", async ({
  page,
  request,
}) => {
  const token = await apiToken(request, OWNER)
  const category = await post(request, token, "/api/v1/categories", { name: "Importados E2E" })
  await post(request, token, "/api/v1/suppliers", { name: "Importadora Sur" })
  const base = { category_id: category.id, cost: "100", ...TAXES, initial_stock: "0" }
  const cafe = await post(request, token, "/api/v1/products", { ...base, name: "Cafe E2E", sku: "E2E-CAF" })
  const te = await post(request, token, "/api/v1/products", { ...base, name: "Te E2E", sku: "E2E-TE" })

  await login(page, OWNER)
  await page.getByRole("link", { name: "Órdenes de compra", exact: true }).first().click()

  // --- Orden en dólares (la moneda se elige antes de agregar productos) -----------------------
  await page.getByRole("button", { name: "Nueva orden" }).click()
  let dialog = page.getByRole("dialog", { name: "Nueva orden de compra" })
  await dialog.getByLabel("Proveedor *").selectOption({ label: "Importadora Sur" })
  await dialog.getByLabel("Moneda").selectOption("USD")
  await dialog.getByLabel("Tipo de cambio (pesos por dólar) *").fill("1000")
  await dialog.getByLabel("Agregar producto").fill("Cafe")
  await dialog.getByRole("button", { name: /Cafe E2E/ }).click()
  await expect(dialog.getByLabel("Costo de Cafe E2E")).toHaveValue("") // en dólares no propone el costo en pesos
  await dialog.getByLabel("Cantidad de Cafe E2E").fill("4")
  await dialog.getByLabel("Costo de Cafe E2E").fill("2,5")
  await dialog.getByLabel("Agregar producto").fill("Te")
  await dialog.getByRole("button", { name: /Te E2E/ }).click()
  await dialog.getByLabel("Cantidad de Te E2E").fill("10")
  await dialog.getByLabel("Costo de Te E2E").fill("1")
  await expect(dialog).toContainText("Total: US$20,00")
  await dialog.getByRole("button", { name: "Guardar borrador" }).click()

  let detail = page.getByRole("dialog", { name: "Orden N.º 1 · Importadora Sur" })
  await expect(detail).toContainText("Borrador.")
  await expect(detail).toContainText("Dólar a $1.000,00.")

  // --- Editar el borrador -------------------------------------------------------------------
  await detail.getByRole("button", { name: "Editar" }).click()
  dialog = page.getByRole("dialog", { name: "Editar orden N.º 1" })
  await expect(dialog.getByLabel("Tipo de cambio (pesos por dólar) *")).toHaveValue("1000")
  await dialog.getByLabel("Cantidad de Te E2E").fill("6")
  await expect(dialog).toContainText("Total: US$16,00")
  await dialog.getByRole("button", { name: "Guardar borrador" }).click()
  detail = page.getByRole("dialog", { name: "Orden N.º 1 · Importadora Sur" })
  await expect(detail).toContainText("Total: US$16,00 ($16.000,00)")

  // --- Enviar y recibir en parte, actualizando el costo del café (2,5 × 1000 = 2.500) ---------
  await detail.getByRole("button", { name: "Marcar como enviada" }).click()
  await expect(detail).toContainText("Enviada.")
  await detail.getByRole("button", { name: "Recibir" }).click()
  dialog = page.getByRole("dialog", { name: "Recibir orden N.º 1" })
  await dialog.getByLabel("Recibido de Te E2E").fill("2")
  await dialog.getByLabel("Actualizar el costo a $2.500,00").check()
  await dialog.getByRole("button", { name: "Registrar recepción" }).click()
  detail = page.getByRole("dialog", { name: "Orden N.º 1 · Importadora Sur" })
  await expect(detail).toContainText("Recibida en parte.")

  const cafeNow = await get<Product>(request, token, `/api/v1/products/${cafe.id}`)
  expect([cafeNow.stock_quantity, cafeNow.cost]).toEqual(["4.000", "2500.0000"])

  // --- Cancelar la orden recibida en parte: lo que llegó queda -------------------------------
  await detail.getByRole("button", { name: "Cancelar orden" }).click()
  dialog = page.getByRole("dialog", { name: "Cancelar orden N.º 1" })
  await dialog.getByLabel("Motivo de la cancelación *").fill("Llegó incompleto")
  await dialog.getByRole("button", { name: "Cancelar orden" }).click()
  detail = page.getByRole("dialog", { name: "Orden N.º 1 · Importadora Sur" })
  await expect(detail).toContainText("Cancelada: Llegó incompleto")
  await expect(detail.getByRole("button", { name: "Recibir" })).toHaveCount(0)
  const teNow = await get<Product>(request, token, `/api/v1/products/${te.id}`)
  expect([teNow.stock_quantity, teNow.cost]).toEqual(["2.000", "100.0000"])
  await page.keyboard.press("Escape")

  // --- Un segundo borrador y el filtro por estado --------------------------------------------
  await page.getByRole("button", { name: "Nueva orden" }).click()
  dialog = page.getByRole("dialog", { name: "Nueva orden de compra" })
  await dialog.getByLabel("Proveedor *").selectOption({ label: "Importadora Sur" })
  await dialog.getByLabel("Agregar producto").fill("Te")
  await dialog.getByRole("button", { name: /Te E2E/ }).click()
  await dialog.getByRole("button", { name: "Guardar borrador" }).click()
  await expect(page.getByRole("dialog", { name: "Orden N.º 2 · Importadora Sur" })).toContainText("Borrador.")
  await page.keyboard.press("Escape")

  const rows = page.getByRole("button", { name: /^Orden N\.º/ })
  await expect(rows).toHaveCount(2)
  await page.getByLabel("Estado").selectOption("cancelled")
  await expect(rows).toHaveCount(1)
  await expect(page.getByRole("button", { name: "Orden N.º 1 de Importadora Sur" })).toBeVisible()
  await page.getByLabel("Estado").selectOption("draft")
  await expect(page.getByRole("button", { name: "Orden N.º 2 de Importadora Sur" })).toBeVisible()
  await expect(rows).toHaveCount(1)
  await page.getByLabel("Estado").selectOption("received")
  await expect(page.getByText("Todavía no hay órdenes en este estado.")).toBeVisible()

  // --- Reportes: lo recibido hoy en pesos, y otro período sin compras ------------------------
  await page.getByRole("link", { name: "Reportes", exact: true }).first().click()
  const purchases = page.getByRole("list", { name: "Compras por proveedor" })
  await expect(purchases).toContainText("Importadora Sur")
  await expect(purchases).toContainText("$12.000,00") // 4 × 2,5 × 1000 + 2 × 1 × 1000

  const yesterday = argentinaDay(-1)
  await page.getByLabel("Desde").fill(yesterday)
  await page.getByLabel("Hasta").fill(yesterday)
  await expect(page.getByText("No se recibieron compras en el período.")).toBeVisible()

  await page.getByLabel("Desde").fill(argentinaDay(0))
  await expect(page.getByRole("alert")).toHaveText("La fecha de inicio no puede ser posterior a la de fin.")

  await page.getByRole("button", { name: "Últimos 7 días" }).click()
  await expect(page.getByRole("alert")).toHaveCount(0)
  await expect(page.getByRole("list", { name: "Compras por proveedor" })).toContainText("$12.000,00")
})

test("el cajero solo ve la Caja, cobra con pagos combinados y no puede anular", async ({ page, request }) => {
  const token = await apiToken(request, OWNER)
  const r = await request.post("/api/v1/users", {
    headers: { Authorization: `Bearer ${token}` },
    data: { email: CASHIER, password: PASSWORD, role: "cashier" },
  })
  expect(r.status(), await r.text()).toBe(201)
  const category = await post(request, token, "/api/v1/categories", { name: "Kiosco E2E" })
  const galletitas = await post(request, token, "/api/v1/products", {
    category_id: category.id,
    cost: "100",
    ...TAXES,
    name: "Galletitas E2E",
    sku: "E2E-GAL",
    initial_stock: "5",
  })

  await login(page, CASHIER)
  await expect(page).toHaveURL(/\/caja/)
  await expect(page.getByRole("link", { name: "Caja", exact: true }).first()).toBeVisible()
  for (const name of ["Órdenes de compra", "Reportes", "Productos", "Dashboard"]) {
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0)
  }
  // Entrar por la dirección a una pantalla sin permiso lo devuelve a la Caja.
  await page.goto("/reportes")
  await expect(page).toHaveURL(/\/caja/)
  await page.goto("/ordenes-de-compra")
  await expect(page).toHaveURL(/\/caja/)

  // --- Abrir caja y cobrar con efectivo y tarjeta: 3 × 168,075 = 504,23 ----------------------
  await page.getByLabel("Efectivo inicial *").fill("500")
  await page.getByRole("button", { name: "Abrir caja" }).click()
  await page.getByLabel("Buscar producto").fill("Galletitas")
  await page.getByRole("button", { name: /Galletitas E2E/ }).click()
  await page.getByLabel("Cantidad de Galletitas E2E").fill("3")
  await expect(page.getByTestId("sale-total")).toHaveText("$504,23")
  await page.getByLabel("Efectivo", { exact: true }).fill("300")
  await page.getByLabel("Tarjeta", { exact: true }).fill("200")
  await page.getByRole("button", { name: "Cobrar $504,23" }).click()
  await expect(page.getByRole("alert")).toHaveText("Los pagos tienen que sumar $504,23.")
  await page.getByLabel("Tarjeta", { exact: true }).fill("204,23")
  await page.getByRole("button", { name: "Cobrar $504,23" }).click()
  await expect(page.getByRole("status").filter({ hasText: "Venta N.º 1 registrada" })).toBeVisible()

  type Sale = { payments: { method: string; amount: string }[] }
  const sales = await get<{ items: { id: string }[] }>(request, token, "/api/v1/sales")
  const sale = await get<Sale>(request, token, `/api/v1/sales/${sales.items[0].id}`)
  expect(sale.payments).toEqual([
    { method: "card", amount: "204.23" },
    { method: "cash", amount: "300.00" },
  ])
  const after = await get<Product>(request, token, `/api/v1/products/${galletitas.id}`)
  expect(after.stock_quantity).toBe("2.000")

  // --- El cajero ve su venta pero no la puede anular ----------------------------------------
  await page.getByRole("button", { name: /N\.º 1/ }).click()
  const detail = page.getByRole("dialog")
  await expect(detail).toContainText("Venta N.º 1")
  await expect(detail.getByRole("button", { name: "Anular", exact: true })).toHaveCount(0)
  await page.keyboard.press("Escape")

  // --- Cierre: esperado 500 + 300 en efectivo (la tarjeta no entra en la caja) --------------
  await page.getByRole("button", { name: "Cerrar caja" }).click()
  const close = page.getByRole("dialog")
  await expect(close).toContainText("Efectivo esperado: $800,00")
  await close.getByLabel("Efectivo contado *").fill("800")
  await close.getByRole("button", { name: "Cerrar caja" }).click()
  await expect(close).toContainText("Caja cerrada")
})
