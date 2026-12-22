import { expect, test, type APIRequestContext } from "@playwright/test"

/**
 * Recorrido real de la Caja: login, abrir caja, venta con vuelto, ticket, producto sin stock,
 * rechazo del servidor cuando el stock se acaba en el medio, anulación (devuelve el stock), retiro
 * de efectivo y cierre con diferencia. El dueño del comercio lo crea el workflow con la CLI del operador.
 */

const EMAIL = process.env.E2E_EMAIL ?? "dueno@ejemplo.com"
const PASSWORD = process.env.E2E_PASSWORD ?? "clave-e2e-1234"
const CSRF = { "X-Requested-By": "sistema-comercial" }

type Product = { id: string; stock_quantity: string }

async function apiToken(request: APIRequestContext): Promise<string> {
  const r = await request.post("/api/v1/auth/login", { data: { email: EMAIL, password: PASSWORD }, headers: CSRF })
  expect(r.ok(), await r.text()).toBeTruthy()
  const body = (await r.json()) as { access_token: string }
  return body.access_token
}

async function createProduct(
  request: APIRequestContext,
  token: string,
  categoryId: string,
  name: string,
  sku: string,
  stock: string,
): Promise<Product> {
  const r = await request.post("/api/v1/products", {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      name,
      sku,
      category_id: categoryId,
      cost: "100",
      markup_pct: "35",
      iva_pct: "21",
      ganancias_pct: "0",
      iibb_pct: "3.5",
      otros_pct: "0",
      initial_stock: stock,
    },
  })
  expect(r.status(), await r.text()).toBe(201)
  return (await r.json()) as Product
}

async function stockOf(request: APIRequestContext, token: string, id: string): Promise<string> {
  const r = await request.get(`/api/v1/products/${id}`, { headers: { Authorization: `Bearer ${token}` } })
  expect(r.ok(), await r.text()).toBeTruthy()
  return ((await r.json()) as Product).stock_quantity
}

test("caja de punta a punta contra el backend real", async ({ page, request }) => {
  // --- Datos: categoría y productos (precio 168,075 con los impuestos de arriba) ---------------
  const token = await apiToken(request)
  const auth = { Authorization: `Bearer ${token}` }
  const category = await request.post("/api/v1/categories", { headers: auth, data: { name: "Bebidas E2E" } })
  expect(category.status(), await category.text()).toBe(201)
  const categoryId = ((await category.json()) as { id: string }).id
  const gaseosa = await createProduct(request, token, categoryId, "Gaseosa E2E", "E2E-GAS", "5")
  await createProduct(request, token, categoryId, "Agotado E2E", "E2E-AGO", "0")
  const ultimo = await createProduct(request, token, categoryId, "Ultimo E2E", "E2E-ULT", "1")

  // --- Login --------------------------------------------------------------------------------
  await page.goto("/login")
  await page.getByLabel("Correo electrónico").fill(EMAIL)
  await page.getByLabel("Contraseña").fill(PASSWORD)
  await page.getByRole("button", { name: "Ingresar" }).click()
  await expect(page).not.toHaveURL(/\/login/)
  await page.getByRole("link", { name: "Caja", exact: true }).first().click()

  // --- Abrir caja ---------------------------------------------------------------------------
  await expect(page.getByText("Tu caja está cerrada")).toBeVisible()
  await page.getByLabel("Efectivo inicial *").fill("1000")
  await page.getByRole("button", { name: "Abrir caja" }).click()
  await expect(page.getByRole("button", { name: "Cerrar caja" })).toBeVisible()

  // --- Venta con vuelto ---------------------------------------------------------------------
  await page.getByLabel("Buscar producto").fill("Gaseosa E2E")
  await page.getByRole("button", { name: /Gaseosa E2E/ }).click()
  const quantity = page.getByLabel("Cantidad de Gaseosa E2E")
  await quantity.fill("2")
  await expect(page.getByTestId("sale-total")).toHaveText("$336,15")
  await page.getByRole("button", { name: "Todo en efectivo" }).click()
  await page.getByLabel("Recibido en efectivo").fill("500")
  await expect(page.getByText("Vuelto:")).toContainText("$163,85")
  await page.getByRole("button", { name: "Cobrar $336,15" }).click()
  const done = page.getByRole("status").filter({ hasText: "Venta N.º 1 registrada" })
  await expect(done).toBeVisible()
  expect(await stockOf(request, token, gaseosa.id)).toBe("3.000")

  // --- Ticket -------------------------------------------------------------------------------
  const [ticket] = await Promise.all([
    page.waitForEvent("popup"),
    done.getByRole("button", { name: "Imprimir ticket" }).click(),
  ])
  await expect(ticket.locator("body")).toContainText("Ticket N.º 1")
  await expect(ticket.locator("body")).toContainText("Gaseosa E2E")
  await expect(ticket.locator("body")).toContainText("Comprobante no válido como factura")
  await ticket.close()

  // --- Producto sin stock: no se puede agregar ----------------------------------------------
  await page.getByLabel("Buscar producto").fill("Agotado E2E")
  const agotado = page.getByRole("button", { name: /Agotado E2E/ })
  await expect(agotado).toContainText("Sin stock")
  await expect(agotado).toBeDisabled()
  await page.getByLabel("Buscar producto").fill("")

  // --- El stock se acaba entre que se agrega y se cobra: el servidor rechaza ---------------
  await page.getByLabel("Buscar producto").fill("Ultimo E2E")
  await page.getByRole("button", { name: /Ultimo E2E/ }).click()
  const adjust = await request.post(`/api/v1/products/${ultimo.id}/stock-movements`, {
    headers: auth,
    data: { kind: "adjustment_out", quantity: "1", reason: "Vendido en otra caja" },
  })
  expect(adjust.status(), await adjust.text()).toBe(201)
  await page.getByRole("button", { name: "Todo en tarjeta" }).click()
  await page.getByRole("button", { name: /^Cobrar/ }).click()
  await expect(page.getByRole("alert")).toHaveText("No hay stock suficiente: el saldo no puede quedar negativo.")
  await page.getByRole("button", { name: "Quitar Ultimo E2E" }).click()
  await expect(page.getByRole("alert")).toHaveCount(0)

  // --- Anulación: vuelve el stock y sale de los totales -------------------------------------
  await page.getByRole("button", { name: /N\.º 1/ }).click()
  const detail = page.getByRole("dialog")
  await expect(detail).toContainText("Venta N.º 1")
  await detail.getByRole("button", { name: "Anular", exact: true }).click()
  await detail.getByLabel("Motivo de la anulación *").fill("Prueba de anulación")
  await detail.getByRole("button", { name: "Anular venta" }).click()
  await expect(detail).toContainText("Anulada: Prueba de anulación")
  expect(await stockOf(request, token, gaseosa.id)).toBe("5.000")
  await page.keyboard.press("Escape")
  await expect(detail).toBeHidden()

  // --- Retiro de efectivo: más de lo que hay se rechaza, un retiro válido baja lo esperado --
  await page.getByLabel("Tipo").selectOption("cash_out")
  await page.getByLabel("Monto *").fill("5000")
  await page.getByLabel("Motivo *").fill("Depósito en el banco")
  await page.getByRole("button", { name: "Registrar" }).click()
  await expect(page.getByRole("alert")).toHaveText("No hay tanto efectivo en la caja para retirar.")
  await page.getByLabel("Monto *").fill("100")
  await page.getByRole("button", { name: "Registrar" }).click()
  await expect(page.getByText("$900,00").first()).toBeVisible()

  // --- Cierre con diferencia (esperado 900: la venta en efectivo se anuló y se retiraron 100)
  await page.getByRole("button", { name: "Cerrar caja" }).click()
  const close = page.getByRole("dialog")
  await expect(close).toContainText("Efectivo esperado: $900,00")
  await close.getByLabel("Efectivo contado *").fill("890")
  await close.getByRole("button", { name: "Cerrar caja" }).click()
  await expect(close).toContainText("Caja cerrada")
  await expect(close).toContainText("−$10,00")
  await close.getByRole("button", { name: "Listo" }).click()
  await expect(page.getByText("Tu caja está cerrada")).toBeVisible()
})
