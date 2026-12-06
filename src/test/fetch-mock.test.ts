import { afterEach, expect, it } from "vitest"

import { mockFetch } from "./fetch-mock"

let restore: (() => void) | undefined
afterEach(() => restore?.())

it("responde por método y ruta y registra las llamadas", async () => {
  const mock = mockFetch({
    "GET /api/v1/products": { items: [], total: 0 },
    "POST /api/v1/products": { status: 201, body: { id: "1" } },
  })
  restore = mock.restore

  const list = await fetch("/api/v1/products?page=1")
  expect(list.status).toBe(200)
  expect(await list.json()).toEqual({ items: [], total: 0 })

  const created = await fetch("/api/v1/products", { method: "POST", body: JSON.stringify({ sku: "A" }) })
  expect(created.status).toBe(201)

  expect(mock.calls).toHaveLength(2)
  expect(mock.calls[1]).toMatchObject({ method: "POST", path: "/api/v1/products", body: { sku: "A" } })
  expect(mock.calls[0].search).toBe("?page=1")
})

it("una ruta sin registrar da 404 con un mensaje claro", async () => {
  const mock = mockFetch({})
  restore = mock.restore
  const res = await fetch("/api/v1/nada", { method: "DELETE" })
  expect(res.status).toBe(404)
  expect(JSON.stringify(await res.json())).toContain("DELETE /api/v1/nada")
})

it("acepta una función como respuesta", async () => {
  const mock = mockFetch({ "GET /x": () => ({ status: 409, body: { detail: "sku_taken" } }) })
  restore = mock.restore
  const res = await fetch("/x")
  expect(res.status).toBe(409)
})
