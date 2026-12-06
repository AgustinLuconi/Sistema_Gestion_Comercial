import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router"
import { render } from "@testing-library/react"
import type { ReactElement } from "react"

import { AuthContext, type AuthState } from "@/auth/use-auth"
import type { Me } from "@/auth/session"

export const testMe: Me = {
  permissions: [
    "catalog.read",
    "sales.create",
    "cash.own",
    "cash.all",
    "sales.void",
    "catalog.manage",
    "purchasing.manage",
    "reports.view",
    "settings.manage",
    "users.manage",
  ],
  role: "owner",
  tenant: { id: "00000000-0000-0000-0000-000000000001", name: "Comercio de prueba" },
  user: { id: "00000000-0000-0000-0000-000000000002", email: "dueno@example.com" },
}

export type RenderOptions = {
  /** Perfil de la sesión simulada; por defecto un dueño con todos los permisos. */
  me?: Me
  /** Ruta inicial del router en memoria. */
  route?: string
}

/** Renderiza `ui` con QueryClient nuevo (sin reintentos), contexto de auth simulado y router en memoria. */
export function renderWithProviders(ui: ReactElement, { me = testMe, route = "/" }: RenderOptions = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  })
  const auth: AuthState = {
    status: "authenticated",
    me,
    can: (permission) => me.permissions.includes(permission),
    login: () => Promise.reject(new Error("login no simulado")),
    logout: () => Promise.resolve(),
  }
  // Cualquier ruta muestra `ui`: los `Link` y `useNavigate` funcionan sin montar el árbol real.
  const rootRoute = createRootRoute({ component: () => ui, notFoundComponent: () => ui })
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: [route] }),
  })
  const result = render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={auth}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return { ...result, queryClient, router }
}
