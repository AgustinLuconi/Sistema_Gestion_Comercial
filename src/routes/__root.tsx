import { Link, Outlet, createRootRoute } from "@tanstack/react-router"
import { ThemeProvider } from "@/components/theme-provider"
import { Sidebar } from "@/components/sidebar"
import { Topbar } from "@/components/topbar"

export const Route = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFound,
})

function RootLayout() {
  return (
    <ThemeProvider defaultTheme="system" disableTransitionOnChange>
      <div className="flex h-screen bg-background">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar />
          <main className="min-h-0 flex-1 overflow-hidden">
            <Outlet />
          </main>
        </div>
      </div>
    </ThemeProvider>
  )
}

function NotFound() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
      <h2 className="text-2xl font-semibold">Página no encontrada</h2>
      <p className="text-muted-foreground">La dirección que buscás no existe.</p>
      <Link to="/dashboard" className="text-sm font-medium underline underline-offset-4">
        Volver al Dashboard
      </Link>
    </div>
  )
}
