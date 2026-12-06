import createClient, { type Middleware } from "openapi-fetch"
import type { paths } from "./schema"

/** Token de acceso en memoria (nunca en localStorage: el refresh vive en una cookie HttpOnly). */
let accessToken: string | null = null

export const tokenStore = {
  get: (): string | null => accessToken,
  set: (token: string | null): void => {
    accessToken = token
  },
}

const CSRF_HEADER = "X-Requested-By"
const CSRF_VALUE = "sistema-comercial"
const REFRESH_PATH = "/api/v1/auth/refresh"
/** Máximo de intentos de refresh por ronda: si otra pestaña ya rotó la cookie, el 2.º suele acertar. */
const MAX_REFRESH_ATTEMPTS = 2

// Los paths del esquema ya incluyen el prefijo `/api/v1`: baseUrl es solo el origen.
// Absoluto para que también funcione en Node/Vitest (donde no hay `location`).
const origin = typeof location !== "undefined" ? location.origin : "http://localhost"

const sessionEndedListeners = new Set<() => void>()

/** Avisa cuando la sesión terminó de verdad (401 definitivo del refresh). Devuelve la función de baja. */
export function onSessionEnded(listener: () => void): () => void {
  sessionEndedListeners.add(listener)
  return () => {
    sessionEndedListeners.delete(listener)
  }
}

/** Termina la sesión local: borra el token y avisa a los listeners (uno defectuoso no afecta a los demás). */
function endSession(): void {
  tokenStore.set(null)
  sessionEndedListeners.forEach((listener) => {
    try {
      listener()
    } catch (error) {
      console.error("onSessionEnded listener failed", error)
    }
  })
}

/** Códigos 403 que significan que la sesión ya no es válida (comercio suspendido o acceso deshabilitado). */
const SESSION_KILLING_403 = new Set(["tenant_suspended", "membership_disabled"])

/** Lee el `detail` sobre un clon (tolera cuerpo no JSON) y dice si es un 403 que invalida la sesión. */
async function hasSessionKilling403(response: Response): Promise<boolean> {
  const detail = await response
    .clone()
    .json()
    .then(
      (body: { detail?: unknown }) => body?.detail,
      () => undefined,
    )
  return typeof detail === "string" && SESSION_KILLING_403.has(detail)
}

let refreshInFlight: Promise<boolean> | null = null

async function attemptRefresh(): Promise<boolean> {
  for (let attempt = 1; attempt <= MAX_REFRESH_ATTEMPTS; attempt++) {
    let response: Response
    try {
      response = await globalThis.fetch(`${origin}${REFRESH_PATH}`, {
        method: "POST",
        credentials: "include",
        headers: { [CSRF_HEADER]: CSRF_VALUE },
      })
    } catch {
      return false // Error de red: no sabemos si la sesión sigue viva, se conserva el token.
    }
    if (response.ok) {
      try {
        const body = (await response.json()) as { access_token: string }
        tokenStore.set(body.access_token)
        return true
      } catch {
        return false // Cuerpo no JSON: respuesta inválida, se conserva el token.
      }
    }
    if (response.status === 403 && (await hasSessionKilling403(response))) {
      endSession()
      return false
    }
    if (response.status !== 401) return false
  }
  // 401 en todos los intentos: la sesión terminó de verdad.
  endSession()
  return false
}

/** Renueva el token de acceso con la cookie de refresh. Los refrescos concurrentes comparten una promesa. */
export function refreshSession(): Promise<boolean> {
  refreshInFlight ??= attemptRefresh().finally(() => {
    refreshInFlight = null
  })
  return refreshInFlight
}

// Copias del request original (sin consumir) para poder reenviarlo tras un 401.
const pending = new Map<string, Request>()

const authMiddleware: Middleware = {
  onRequest({ request, id }) {
    const token = tokenStore.get()
    if (token) request.headers.set("Authorization", `Bearer ${token}`)
    pending.set(id, request.clone())
    return request
  },
  async onResponse({ response, id, schemaPath, options }) {
    const original = pending.get(id)
    pending.delete(id)
    if (response.status === 403 && !schemaPath.startsWith("/api/v1/auth/")) {
      if (await hasSessionKilling403(response)) endSession()
      return response
    }
    if (response.status !== 401 || !original || schemaPath.startsWith("/api/v1/auth/")) {
      return response
    }
    if (!(await refreshSession())) return response
    const retry = new Request(original, { headers: original.headers })
    retry.headers.set("Authorization", `Bearer ${tokenStore.get()}`)
    return options.fetch(retry)
  },
  onError({ id }) {
    pending.delete(id)
  },
}

export const api = createClient<paths>({
  baseUrl: origin,
  // Se resuelve en cada llamada para que los tests puedan sustituir `fetch`.
  fetch: (request) => globalThis.fetch(request),
})
api.use(authMiddleware)
