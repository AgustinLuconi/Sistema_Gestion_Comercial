import { Outlet, createFileRoute, redirect } from "@tanstack/react-router"
import { canAccess, firstAllowedPath } from "@/auth/access"
import { Sidebar } from "@/components/sidebar"
import { Topbar } from "@/components/topbar"

// Ruta de layout sin segmento de URL: el shell y la guarda de acceso de todas las pantallas.
export const Route = createFileRoute("/_app")({
  beforeLoad: ({ context, location }) => {
    const me = context.auth.me
    if (!me) throw redirect({ to: "/login", replace: true })
    if (!canAccess(me.permissions, location.pathname)) {
      throw redirect({ to: firstAllowedPath(me.permissions) ?? "/login", replace: true })
    }
  },
  component: AppShell,
})

function AppShell() {
  return (
    <div className="flex h-screen bg-background">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="min-h-0 flex-1 overflow-hidden">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
