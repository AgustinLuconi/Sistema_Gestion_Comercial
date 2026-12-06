import { vi } from "vitest"

export type MockReply = { status?: number; body?: unknown }
export type MockRoute = MockReply | unknown | ((call: RecordedCall) => MockReply | Promise<MockReply>)
export type RecordedCall = {
  method: string
  path: string
  search: string
  body: unknown
  headers: Headers
}

/** Una respuesta con forma `{ status?, body? }` se usa tal cual; cualquier otro valor es el cuerpo con 200. */
function toReply(value: unknown): MockReply {
  if (value && typeof value === "object" && ("status" in value || "body" in value)) return value as MockReply
  return { status: 200, body: value }
}

/**
 * Sustituye `fetch` global. Las rutas se escriben `"MÉTODO /ruta"` (sin query). Registra cada llamada en
 * `calls`; una ruta sin registrar responde 404 con el método y la ruta en el cuerpo.
 */
export function mockFetch(routes: Record<string, MockRoute>) {
  const calls: RecordedCall[] = []
  const spy = vi.fn(async (input: Request | string | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(new URL(String(input), "http://localhost"), init)
    const url = new URL(request.url)
    const method = request.method.toUpperCase()
    const text = await request.text()
    let body: unknown = undefined
    if (text) {
      try {
        body = JSON.parse(text)
      } catch {
        body = text
      }
    }
    const call: RecordedCall = { method, path: url.pathname, search: url.search, body, headers: request.headers }
    calls.push(call)
    const key = `${method} ${url.pathname}`
    if (!Object.hasOwn(routes, key)) {
      return Response.json({ detail: `mockFetch: ruta sin registrar ${key}` }, { status: 404 })
    }
    const route = routes[key]
    const reply = toReply(typeof route === "function" ? await route(call) : route)
    const status = reply.status ?? 200
    // 204, 205 y 304 no admiten cuerpo (`Response.json` lanzaría).
    if (status === 204 || status === 205 || status === 304) return new Response(null, { status })
    return Response.json(reply.body ?? null, { status })
  })
  vi.stubGlobal("fetch", spy)
  return { calls, fetch: spy, restore: () => vi.unstubAllGlobals() }
}
