import { api, refreshSession, tokenStore } from "@/api/client"
import { queryClient } from "@/api/query"
import type { components } from "@/api/schema"

export type Me = components["schemas"]["MeResponse"]
export type Membership = components["schemas"]["MembershipOut"]

export type LoginErrorCode =
  | "invalid_credentials"
  | "throttled"
  | "tenant_suspended"
  | "membership_disabled"
  | "unknown"

export type LoginResult =
  | { kind: "ok"; me: Me }
  | { kind: "choose_tenant"; memberships: Membership[] }
  | { kind: "error"; code: LoginErrorCode }

const CSRF = { "x-requested-by": "sistema-comercial" }

async function fetchMe(): Promise<Me | null> {
  try {
    const { data } = await api.GET("/api/v1/me")
    return data ?? null
  } catch {
    return null
  }
}

/** Intenta recuperar la sesión con la cookie de refresh; devuelve el perfil o `null`. */
export async function bootstrapSession(): Promise<Me | null> {
  if (!(await refreshSession())) return null
  const me = await fetchMe()
  if (!me) tokenStore.set(null)
  return me
}

function errorCode(status: number, detail: unknown): LoginErrorCode {
  if (status === 401) return "invalid_credentials"
  if (status === 429) return "throttled"
  if (status === 403 && (detail === "tenant_suspended" || detail === "membership_disabled")) return detail
  return "unknown"
}

export async function loginRequest(input: {
  email: string
  password: string
  tenant_id?: string
}): Promise<LoginResult> {
  try {
    const { data, response, error } = await api.POST("/api/v1/auth/login", { body: input })
    if (!data) {
      const detail = (error as { detail?: unknown } | undefined)?.detail
      return { kind: "error", code: errorCode(response.status, detail) }
    }
    if (data.access_token === null) return { kind: "choose_tenant", memberships: data.memberships }
    // Nueva sesión: nada de la anterior debe sobrevivir en la caché.
    queryClient.clear()
    tokenStore.set(data.access_token)
    const me = await fetchMe()
    if (!me) {
      tokenStore.set(null)
      return { kind: "error", code: "unknown" }
    }
    return { kind: "ok", me }
  } catch {
    return { kind: "error", code: "unknown" }
  }
}

export async function logoutRequest(): Promise<void> {
  try {
    await api.POST("/api/v1/auth/logout", { params: { header: CSRF } })
  } catch {
    // Sin red igual se cierra la sesión local.
  } finally {
    tokenStore.set(null)
    queryClient.clear()
  }
}
