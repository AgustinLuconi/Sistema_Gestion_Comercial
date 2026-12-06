import { Link, Outlet, createRootRouteWithContext } from "@tanstack/react-router"
import { ThemeProvider } from "@/components/theme-provider"
import type { AuthState } from "@/auth/use-auth"

export const Route = createRootRouteWithContext<{ auth: AuthState }>()({
  component: RootLayout,
  notFoundComponent: NotFound,
})

function RootLayout() {
  return (
    <ThemeProvider defaultTheme="system" disableTransitionOnChange>
      <Outlet />
    </ThemeProvider>
  )
}

function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center">
      <h2 className="text-2xl font-semibold">Página no encontrada</h2>
      <p className="text-muted-foreground">La dirección que buscás no existe.</p>
      <Link to="/" className="text-sm font-medium underline underline-offset-4">
        Volver al inicio
      </Link>
    </div>
  )
}
