import { expect, test, type APIRequestContext } from "@playwright/test"

/**
 * Recorrido real de Compras y Reportes: armar una orden, enviarla, recibirla en parte (actualizando el costo
 * de un producto y del otro no), cancelar otra orden, y ver en Reportes las ventas, las compras y el stock.
 * Usa su propio comercio (lo crea el workflow con la CLI) para que las ventas de la prueba de Caja no se
 * mezclen con estos números.
 */

const EMAIL = process.env.E2E_COMPRAS_EMAIL ?? "compras@ejemplo.com"
const PASSWORD = process.env.E2E_PASSWORD ?? "clave-e2e-1234"
const CSRF = { "X-Requested-By": "sistema-comercial" }

type Product = { id: string; stock_quantity: string; cost: string; sale_price: string }

async function apiToken(request: APIRequestContext): Promise<string> {
  const r = await request.post("/api/v1/auth/login", { data: { email: EMAIL, password: PASSWORD }, headers: CSRF })
  expect(r.ok(), await r.text()).toBeTruthy()
  return ((await r.json()) as { access_token: string }).access_token
}

async function post(request: APIRequestContext, token: string, path: string, data: object): Promise<{ id: string }> {
  const r = await request.post(path, { headers: { Authorization: `Bearer ${token}` }, data })
  expect(r.status(), await r.text()).toBe(201)
  return (await r.json()) as { id: string }
}

async function product(request: APIRequestContext, token: string, id: string): Promise<Product> {
  const r = await request.get(`/api/v1/products/${id}`, { headers: { Authorization: `Bearer ${token}` } })
  expect(r.ok(), await r.text()).toBeTruthy()
  return (await r.json()) as Product
}

test("compras y reportes de punta a punta contra el backend real", async ({ page, request }) => {
  // --- Datos: proveedor y productos (costo 100 → precio 168,075 con estos impuestos) -----------
  const token = await apiToken(request)
  const category = await post(request, token, "/api/v1/categories", { name: "Almacén E2E" })
  await post(request, token, "/api/v1/suppliers", { name: "Distribuidora Norte" })
  const base = {
    category_id: category.id,
    cost: "100",
    markup_pct: "35",
    iva_pct: "21",
    ganancias_pct: "0",
    iibb_pct: "3.5",
    otros_pct: "0",
  }
  const yerba = await post(request, token, "/api/v1/products", {
    ...base,
    name: "Yerba E2E",
    sku: "E2E-YER",
    initial_stock: "2",
    min_stock: "5",
  })
  const azucar = await post(request, token, "/api/v1/products", {
    ...base,
    name: "Azucar E2E",
    sku: "E2E-AZU",
    initial_stock: "0",
  })
  const fideos = await post(request, token, "/api/v1/products", {
    ...base,
    name: "Fideos E2E",
    sku: "E2E-FID",
    initial_stock: "10",
  })
  await post(request, token, "/api/v1/products", { ...base, name: "Sal E2E", sku: "E2E-SAL", initial_stock: "0" })

  // Una venta, para que los reportes tengan ventas: 2 fideos × 168,075 = 336,15.
  await post(request, token, "/api/v1/cash-sessions", { opening_amount: "0" })
  await post(request, token, "/api/v1/sales", {
    items: [{ product_id: fideos.id, quantity: "2" }],
    payments: [{ method: "cash", amount: "336.15" }],
  })

  // --- Login --------------------------------------------------------------------------------
  await page.goto("/login")
  await page.getByLabel("Correo electrónico").fill(EMAIL)
  await page.getByLabel("Contraseña").fill(PASSWORD)
  await page.getByRole("button", { name: "Ingresar" }).click()
  await expect(page).not.toHaveURL(/\/login/)
  await page.getByRole("link", { name: "Órdenes de compra", exact: true }).first().click()
  await expect(page.getByText("Todavía no hay órdenes.")).toBeVisible()

  // --- Orden 1: borrador con dos productos --------------------------------------------------
  await page.getByRole("button", { name: "Nueva orden" }).click()
  let dialog = page.getByRole("dialog", { name: "Nueva orden de compra" })
  await dialog.getByLabel("Proveedor *").selectOption({ label: "Distribuidora Norte" })
  await dialog.getByLabel("Agregar producto").fill("Yerba")
  await dialog.getByRole("button", { name: /Yerba E2E/ }).click()
  await expect(dialog.getByLabel("Costo de Yerba E2E")).toHaveValue("100")
  await dialog.getByLabel("Cantidad de Yerba E2E").fill("10")
  await dialog.getByLabel("Costo de Yerba E2E").fill("120")
  await dialog.getByLabel("Agregar producto").fill("Azucar")
  await dialog.getByRole("button", { name: /Azucar E2E/ }).click()
  await dialog.getByLabel("Cantidad de Azucar E2E").fill("5")
  await dialog.getByLabel("Costo de Azucar E2E").fill("80")
  await expect(dialog).toContainText("Total: $1.600,00")
  await dialog.getByRole("button", { name: "Guardar borrador" }).click()

  let detail = page.getByRole("dialog", { name: "Orden N.º 1 · Distribuidora Norte" })
  await expect(detail).toContainText("Borrador.")
  await detail.getByRole("button", { name: "Marcar como enviada" }).click()
  await expect(detail).toContainText("Enviada.")

  // --- Recepción parcial: costo nuevo solo en la yerba --------------------------------------
  await detail.getByRole("button", { name: "Recibir" }).click()
  dialog = page.getByRole("dialog", { name: "Recibir orden N.º 1" })
  await expect(dialog.getByLabel("Recibido de Yerba E2E")).toHaveValue("10")
  await dialog.getByLabel("Recibido de Azucar E2E").fill("3")
  await dialog.getByLabel("Actualizar el costo a $120,00").check()
  await dialog.getByLabel("Notas (por ejemplo, número de remito)").fill("Remito 0001-123")
  await dialog.getByRole("button", { name: "Registrar recepción" }).click()

  detail = page.getByRole("dialog", { name: "Orden N.º 1 · Distribuidora Norte" })
  await expect(detail).toContainText("Recibida en parte.")
  await expect(detail).toContainText("Yerba E2E: 10 (costo actualizado)")
  await expect(detail).toContainText("Azucar E2E: 3")
  await expect(detail).toContainText("Remito 0001-123")

  const yerbaNow = await product(request, token, yerba.id)
  expect([yerbaNow.stock_quantity, yerbaNow.cost, yerbaNow.sale_price]).toEqual(["12.000", "120.0000", "201.6900"])
  const azucarNow = await product(request, token, azucar.id)
  expect([azucarNow.stock_quantity, azucarNow.cost, azucarNow.sale_price]).toEqual(["3.000", "100.0000", "168.0750"])
  await page.keyboard.press("Escape")
  await expect(detail).toBeHidden()

  // --- Orden 2: borrador que se cancela -----------------------------------------------------
  await page.getByRole("button", { name: "Nueva orden" }).click()
  dialog = page.getByRole("dialog", { name: "Nueva orden de compra" })
  await dialog.getByLabel("Proveedor *").selectOption({ label: "Distribuidora Norte" })
  await dialog.getByLabel("Agregar producto").fill("Azucar")
  await dialog.getByRole("button", { name: /Azucar E2E/ }).click()
  await dialog.getByRole("button", { name: "Guardar borrador" }).click()
  detail = page.getByRole("dialog", { name: "Orden N.º 2 · Distribuidora Norte" })
  await detail.getByRole("button", { name: "Cancelar orden" }).click()
  dialog = page.getByRole("dialog", { name: "Cancelar orden N.º 2" })
  await dialog.getByRole("button", { name: "Cancelar orden" }).click()
  await expect(dialog.getByRole("alert")).toHaveText("Indicá el motivo.")
  await dialog.getByLabel("Motivo de la cancelación *").fill("Se pidió por error")
  await dialog.getByRole("button", { name: "Cancelar orden" }).click()
  detail = page.getByRole("dialog", { name: "Orden N.º 2 · Distribuidora Norte" })
  await expect(detail).toContainText("Cancelada: Se pidió por error")
  await page.keyboard.press("Escape")

  const list = page.getByRole("button", { name: /^Orden N\.º/ })
  await expect(list).toHaveCount(2)
  await expect(page.getByRole("button", { name: "Orden N.º 1 de Distribuidora Norte" })).toContainText(
    "Recibida en parte",
  )
  await expect(page.getByRole("button", { name: "Orden N.º 2 de Distribuidora Norte" })).toContainText("Cancelada")

  // --- Reportes -----------------------------------------------------------------------------
  await page.getByRole("link", { name: "Reportes", exact: true }).first().click()
  const payments = page.getByRole("list", { name: "Cobros por medio de pago" })
  await expect(payments).toContainText("Efectivo")
  await expect(payments).toContainText("$336,15")
  await expect(page.getByText("Ticket promedio").locator("..")).toContainText("$336,15")

  const top = page.getByRole("list", { name: "Productos más vendidos" })
  await expect(top).toContainText("Fideos E2E")
  await expect(top).toContainText("2 · $336,15")

  // Recibido: 10 × 120 + 3 × 80 = 1.440; la orden cancelada no suma.
  const purchases = page.getByRole("list", { name: "Compras por proveedor" })
  await expect(purchases).toContainText("Distribuidora Norte")
  await expect(purchases).toContainText("(1 recepción)")
  await expect(purchases).toContainText("$1.440,00")

  // Stock: yerba 12 × 120 + azúcar 3 × 100 + fideos 8 × 100 = 2.540 al costo;
  // 12 × 201,69 + 3 × 168,075 + 8 × 168,075 = 4.269,105 → 4.269,11 a precio de venta.
  await expect(page.getByText(/Valor al costo:/)).toContainText("$2.540,00")
  await expect(page.getByText(/Valor a precio de venta:/)).toContainText("$4.269,11")
  const alerts = page.getByRole("list", { name: "Productos para reponer" })
  await expect(alerts).toContainText("Sal E2E")
  await expect(alerts).not.toContainText("Yerba E2E") // tenía 2 con mínimo 5; con la compra quedó en 12
})
