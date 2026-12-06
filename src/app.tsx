import { useEffect } from "react"
import { RouterProvider, type AnyRouter } from "@tanstack/react-router"
import { useAuth } from "./auth/use-auth"

type AppRouter = AnyRouter

export function App({ router }: { router: AppRouter }) {
  const auth = useAuth()

  // Las guardas leen `auth.me`: al cambiar la sesión se reevalúan.
  useEffect(() => {
    if (auth.status !== "loading") void router.invalidate()
  }, [auth.me, auth.status, router])

  if (auth.status === "loading") {
    return (
      <div
        role="status"
        aria-label="Cargando"
        className="flex min-h-screen items-center justify-center bg-background"
      >
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-muted border-t-primary" />
      </div>
    )
  }
  return <RouterProvider router={router} context={{ auth }} />
}
