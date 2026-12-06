import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { api, onSessionEnded, refreshSession, tokenStore } from "./client"

const fetchMock = vi.fn<(input: Request | string, init?: RequestInit) => Promise<Response>>()

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

const urlOf = (input: Request | string) => (typeof input === "string" ? input : input.url)
const isRefresh = (input: Request | string) => urlOf(input).endsWith("/api/v1/auth/refresh")
const callsTo = (pred: (input: Request | string) => boolean) =>
  fetchMock.mock.calls.filter(([input]) => pred(input))

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
  tokenStore.set(null)
})
afterEach(() => vi.unstubAllGlobals())

test("attaches bearer token when set", async () => {
  tokenStore.set("tok-1")
  fetchMock.mockResolvedValueOnce(json(200, { ok: true }))
  await api.GET("/api/v1/me")
  const request = fetchMock.mock.calls[0][0] as Request
  expect(request.headers.get("Authorization")).toBe("Bearer tok-1")
})

test("refreshes once on 401 and retries the request", async () => {
  tokenStore.set("old")
  fetchMock.mockImplementation(async (input) => {
    if (isRefresh(input)) return json(200, { access_token: "new" })
    const auth = (input as Request).headers.get("Authorization")
    return auth === "Bearer new" ? json(200, { ok: true }) : json(401, { detail: "expired" })
  })
  const result = await api.GET("/api/v1/me")
  expect(result.response.status).toBe(200)
  expect(callsTo(isRefresh)).toHaveLength(1)
  const refreshInit = callsTo(isRefresh)[0][1]
  expect(refreshInit?.credentials).toBe("include")
  expect((refreshInit?.headers as Record<string, string>)["X-Requested-By"]).toBe("sistema-comercial")
  expect(tokenStore.get()).toBe("new")
  expect(callsTo((i) => !isRefresh(i))).toHaveLength(2)
})

test("resends the body of a retried request", async () => {
  tokenStore.set("old")
  const bodies: string[] = []
  fetchMock.mockImplementation(async (input) => {
    if (isRefresh(input)) return json(200, { access_token: "new" })
    const req = input as Request
    bodies.push(await req.text())
    return req.headers.get("Authorization") === "Bearer new" ? json(201, {}) : json(401, {})
  })
  const body = { email: "a@b.com", password: "x", role: "cashier" as const }
  const result = await api.POST("/api/v1/users", { body })
  expect(result.response.status).toBe(201)
  expect(bodies).toHaveLength(2)
  expect(JSON.parse(bodies[1])).toEqual(body)
})

test("does not loop if refresh fails", async () => {
  tokenStore.set("old")
  fetchMock.mockImplementation(async (input) =>
    isRefresh(input) ? json(401, { detail: "no session" }) : json(401, { detail: "expired" }),
  )
  const result = await api.GET("/api/v1/me")
  expect(result.response.status).toBe(401)
  expect(tokenStore.get()).toBeNull()
  // Máximo 2 intentos de refresh y una sola petición original (sin reintento).
  expect(callsTo(isRefresh)).toHaveLength(2)
  expect(callsTo((i) => !isRefresh(i))).toHaveLength(1)
})

test("retries the refresh once when the first refresh gets 401", async () => {
  tokenStore.set("old")
  let refreshes = 0
  fetchMock.mockImplementation(async (input) => {
    if (isRefresh(input)) return ++refreshes === 1 ? json(401, {}) : json(200, { access_token: "new" })
    return (input as Request).headers.get("Authorization") === "Bearer new"
      ? json(200, { ok: true })
      : json(401, {})
  })
  const result = await api.GET("/api/v1/me")
  expect(result.response.status).toBe(200)
  expect(refreshes).toBe(2)
})

test("deduplicates concurrent refreshes", async () => {
  tokenStore.set("old")
  fetchMock.mockImplementation(async (input) => {
    if (isRefresh(input)) return json(200, { access_token: "new" })
    return (input as Request).headers.get("Authorization") === "Bearer new"
      ? json(200, { ok: true })
      : json(401, {})
  })
  const results = await Promise.all([api.GET("/api/v1/me"), api.GET("/api/v1/me"), refreshSession()])
  expect(results[0].response.status).toBe(200)
  expect(results[1].response.status).toBe(200)
  expect(callsTo(isRefresh)).toHaveLength(1)
})

test("does not try to refresh when an auth endpoint returns 401", async () => {
  fetchMock.mockResolvedValue(json(401, { detail: "bad credentials" }))
  const result = await api.POST("/api/v1/auth/login", {
    body: { email: "a@b.com", password: "x" },
  })
  expect(result.response.status).toBe(401)
  expect(callsTo(isRefresh)).toHaveLength(0)
})

const expectTokenKept = async (refreshReply: () => Promise<Response>) => {
  tokenStore.set("old")
  fetchMock.mockImplementation(async (input) =>
    isRefresh(input) ? refreshReply() : json(401, { detail: "expired" }),
  )
  const result = await api.GET("/api/v1/me")
  expect(result.response.status).toBe(401)
  expect(tokenStore.get()).toBe("old")
  expect(callsTo((i) => !isRefresh(i))).toHaveLength(1)
}

test("keeps the token when the refresh fetch rejects (network error)", async () => {
  await expectTokenKept(() => Promise.reject(new TypeError("Failed to fetch")))
})

test("keeps the token when the refresh answers 500", async () => {
  await expectTokenKept(async () => json(500, { detail: "boom" }))
})

test("keeps the token when the refresh answers 200 with a non-JSON body", async () => {
  await expectTokenKept(async () => new Response("<html>oops</html>", { status: 200 }))
})

test("notifies session-ended listeners after two 401 refreshes, and stops after unsubscribe", async () => {
  tokenStore.set("old")
  fetchMock.mockImplementation(async () => json(401, {}))
  const listener = vi.fn()
  const off = onSessionEnded(listener)
  await refreshSession()
  expect(listener).toHaveBeenCalledTimes(1)
  expect(tokenStore.get()).toBeNull()
  off()
  await refreshSession()
  expect(listener).toHaveBeenCalledTimes(1)
})

test("does not notify session-ended listeners on network error, 500 or invalid body", async () => {
  tokenStore.set("old")
  const listener = vi.fn()
  const off = onSessionEnded(listener)
  fetchMock.mockRejectedValueOnce(new TypeError("network"))
  await refreshSession()
  fetchMock.mockResolvedValueOnce(json(500, {}))
  await refreshSession()
  fetchMock.mockResolvedValueOnce(new Response("no json", { status: 200 }))
  await refreshSession()
  off()
  expect(listener).not.toHaveBeenCalled()
  expect(tokenStore.get()).toBe("old")
})

test("un listener que lanza no impide notificar a los demás ni rompe la petición", async () => {
  tokenStore.set("old")
  fetchMock.mockImplementation(async () => json(401, {}))
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
  const bad = vi.fn(() => {
    throw new Error("boom")
  })
  const good = vi.fn()
  const offBad = onSessionEnded(bad)
  const offGood = onSessionEnded(good)
  await expect(refreshSession()).resolves.toBe(false)
  expect(bad).toHaveBeenCalledTimes(1)
  expect(good).toHaveBeenCalledTimes(1)
  expect(tokenStore.get()).toBeNull()
  offBad()
  offGood()
  consoleError.mockRestore()
})

test("un 403 tenant_suspended o membership_disabled termina la sesión", async () => {
  for (const code of ["tenant_suspended", "membership_disabled"]) {
    tokenStore.set("tok")
    const listener = vi.fn()
    const off = onSessionEnded(listener)
    fetchMock.mockResolvedValueOnce(json(403, { detail: code }))
    const result = await api.GET("/api/v1/me")
    off()
    expect(result.response.status).toBe(403)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(tokenStore.get()).toBeNull()
    expect(callsTo(isRefresh)).toHaveLength(0)
  }
})

test("un 403 con otro código, o sin JSON, no termina la sesión", async () => {
  tokenStore.set("tok")
  const listener = vi.fn()
  const off = onSessionEnded(listener)
  fetchMock.mockResolvedValueOnce(json(403, { detail: "forbidden" }))
  await api.GET("/api/v1/me")
  fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 403 }))
  await api.GET("/api/v1/me")
  off()
  expect(listener).not.toHaveBeenCalled()
  expect(tokenStore.get()).toBe("tok")
})

test("un refresh con 403 tenant_suspended o membership_disabled termina la sesión", async () => {
  for (const code of ["tenant_suspended", "membership_disabled"]) {
    tokenStore.set("old")
    const listener = vi.fn()
    const off = onSessionEnded(listener)
    fetchMock.mockImplementation(async (input) =>
      isRefresh(input) ? json(403, { detail: code }) : json(401, { detail: "expired" }),
    )
    const result = await api.GET("/api/v1/me")
    off()
    expect(result.response.status).toBe(401)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(tokenStore.get()).toBeNull()
  }
})

test("un refresh con 403 de otro código o sin JSON conserva el token", async () => {
  for (const reply of [() => json(403, { detail: "forbidden" }), () => new Response("<html>", { status: 403 })]) {
    tokenStore.set("old")
    const listener = vi.fn()
    const off = onSessionEnded(listener)
    fetchMock.mockImplementation(async (input) => (isRefresh(input) ? reply() : json(401, {})))
    await api.GET("/api/v1/me")
    off()
    expect(listener).not.toHaveBeenCalled()
    expect(tokenStore.get()).toBe("old")
  }
})
