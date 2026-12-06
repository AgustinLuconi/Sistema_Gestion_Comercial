import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { AuthContext, type AuthState } from "./use-auth"
import { bootstrapSession, loginRequest, logoutRequest, type Me } from "./session"

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void bootstrapSession().then((result) => {
      if (cancelled) return
      setMe(result)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const login = useCallback<AuthState["login"]>(async (input) => {
    const result = await loginRequest(input)
    // Un login fallido no toca la sesión vigente; uno exitoso la reemplaza.
    if (result.kind === "ok") setMe(result.me)
    return result
  }, [])

  const logout = useCallback(async () => {
    await logoutRequest()
    setMe(null)
  }, [])

  const auth = useMemo<AuthState>(
    () => ({
      status: loading ? "loading" : me ? "authenticated" : "anonymous",
      me,
      can: (permission) => me?.permissions.includes(permission) ?? false,
      login,
      logout,
    }),
    [loading, me, login, logout],
  )

  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>
}
