import { createContext, useContext } from "react"
import type { Permission } from "@/components/navigation"
import type { LoginResult, Me } from "./session"

export type AuthState = {
  status: "loading" | "anonymous" | "authenticated"
  me: Me | null
  can(permission: Permission): boolean
  login(input: { email: string; password: string; tenant_id?: string }): Promise<LoginResult>
  logout(): Promise<void>
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const auth = useContext(AuthContext)
  if (!auth) throw new Error("useAuth debe usarse dentro de AuthProvider")
  return auth
}
