import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { queryClient } from "@/api/query"
import { tokenStore } from "@/api/client"
import { bootstrapSession, loginRequest, logoutRequest } from "./session"

const fetchMock = vi.fn<(input: Request | string, init?: RequestInit) => Promise<Response>>()

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

const urlOf = (input: Request | string) => (typeof input === "string" ? input : input.url)
const endsWith = (input: Request | string, suffix: string) => urlOf(input).endsWith(suffix)

const me = {
  permissions: ["sales.create"],
  role: "cashier",
  tenant: { id: "t-1", name: "Kiosco" },
  user: { id: "u-1", email: "ana@shop.com" },
}
const membership = (id: string) => ({ tenant_id: id, tenant_name: `Comercio ${id}`, role: "owner" })

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
  tokenStore.set(null)
  queryClient.clear()
})
afterEach(() => vi.unstubAllGlobals())

const input = { email: "ana@shop.com", password: "dev-pass-1" }

test("login with a single membership stores the token and returns me", async () => {
  fetchMock.mockImplementation(async (req) =>
    endsWith(req, "/api/v1/auth/login")
      ? json(200, { access_token: "tok", expires_in: 900, memberships: [membership("t-1")], token_type: "bearer" })
      : json(200, me),
  )
  const result = await loginRequest(input)
  expect(result).toEqual({ kind: "ok", me })
  expect(tokenStore.get()).toBe("tok")
})

test("login with several memberships returns choose_tenant and stores no token", async () => {
  const memberships = [membership("t-1"), membership("t-2")]
  fetchMock.mockResolvedValueOnce(
    json(200, { access_token: null, expires_in: 0, memberships, token_type: "bearer" }),
  )
  const result = await loginRequest(input)
  expect(result).toEqual({ kind: "choose_tenant", memberships })
  expect(tokenStore.get()).toBeNull()
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

test("login maps 401 to invalid_credentials, 429 to throttled and 403 to the body code", async () => {
  fetchMock.mockResolvedValueOnce(json(401, { detail: "invalid_credentials" }))
  expect(await loginRequest(input)).toEqual({ kind: "error", code: "invalid_credentials" })
  fetchMock.mockResolvedValueOnce(json(429, { detail: "too_many_attempts" }))
  expect(await loginRequest(input)).toEqual({ kind: "error", code: "throttled" })
  fetchMock.mockResolvedValueOnce(json(403, { detail: "tenant_suspended" }))
  expect(await loginRequest(input)).toEqual({ kind: "error", code: "tenant_suspended" })
  fetchMock.mockResolvedValueOnce(json(403, { detail: "membership_disabled" }))
  expect(await loginRequest(input)).toEqual({ kind: "error", code: "membership_disabled" })
  fetchMock.mockResolvedValueOnce(json(403, { detail: "forbidden" }))
  expect(await loginRequest(input)).toEqual({ kind: "error", code: "unknown" })
  fetchMock.mockResolvedValueOnce(json(500, {}))
  expect(await loginRequest(input)).toEqual({ kind: "error", code: "unknown" })
  expect(tokenStore.get()).toBeNull()
})

test("login returns unknown on network failure", async () => {
  fetchMock.mockRejectedValueOnce(new TypeError("network"))
  expect(await loginRequest(input)).toEqual({ kind: "error", code: "unknown" })
})

test("login clears the query cache before loading me", async () => {
  queryClient.setQueryData(["otra-sesion"], { secreto: 1 })
  let cacheAtMe: unknown = "no-llamado"
  fetchMock.mockImplementation(async (req) => {
    if (endsWith(req, "/api/v1/auth/login")) {
      return json(200, { access_token: "tok", expires_in: 900, memberships: [membership("t-1")], token_type: "bearer" })
    }
    cacheAtMe = queryClient.getQueryData(["otra-sesion"])
    return json(200, me)
  })
  await loginRequest(input)
  expect(cacheAtMe).toBeUndefined()
  expect(queryClient.getQueryData(["otra-sesion"])).toBeUndefined()
})

test("logout clears the token and the query cache even if the request fails", async () => {
  tokenStore.set("tok")
  queryClient.setQueryData(["datos"], { a: 1 })
  fetchMock.mockRejectedValueOnce(new TypeError("network"))
  await expect(logoutRequest()).resolves.toBeUndefined()
  expect(tokenStore.get()).toBeNull()
  expect(queryClient.getQueryData(["datos"])).toBeUndefined()
})

test("logout sends the CSRF header", async () => {
  tokenStore.set("tok")
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
  await logoutRequest()
  const req = fetchMock.mock.calls[0][0] as Request
  expect(req.url).toMatch(/\/api\/v1\/auth\/logout$/)
  expect(req.headers.get("X-Requested-By")).toBe("sistema-comercial")
})

test("bootstrapSession returns null when refresh fails and me when it succeeds", async () => {
  fetchMock.mockResolvedValueOnce(json(401, { detail: "invalid_refresh" }))
  fetchMock.mockResolvedValueOnce(json(401, { detail: "invalid_refresh" }))
  expect(await bootstrapSession()).toBeNull()

  fetchMock.mockReset()
  fetchMock.mockImplementation(async (req) =>
    endsWith(req, "/api/v1/auth/refresh") ? json(200, { access_token: "new" }) : json(200, me),
  )
  expect(await bootstrapSession()).toEqual(me)
  expect(tokenStore.get()).toBe("new")
})

test("login clears the token and returns unknown when /me fails afterwards", async () => {
  fetchMock.mockImplementation(async (req) =>
    endsWith(req, "/api/v1/auth/login")
      ? json(200, { access_token: "tok", expires_in: 900, memberships: [membership("t-1")], token_type: "bearer" })
      : json(500, {}),
  )
  expect(await loginRequest(input)).toEqual({ kind: "error", code: "unknown" })
  expect(tokenStore.get()).toBeNull()
})

test("the /me request after login carries the new bearer token", async () => {
  let meAuth: string | null = null
  fetchMock.mockImplementation(async (req) => {
    if (endsWith(req, "/api/v1/auth/login")) {
      return json(200, { access_token: "tok-9", expires_in: 900, memberships: [membership("t-1")], token_type: "bearer" })
    }
    meAuth = (req as Request).headers.get("Authorization")
    return json(200, me)
  })
  await loginRequest(input)
  expect(meAuth).toBe("Bearer tok-9")
})

test("bootstrapSession clears the token when refresh works but /me fails", async () => {
  fetchMock.mockImplementation(async (req) =>
    endsWith(req, "/api/v1/auth/refresh") ? json(200, { access_token: "new" }) : json(500, {}),
  )
  expect(await bootstrapSession()).toBeNull()
  expect(tokenStore.get()).toBeNull()
})
