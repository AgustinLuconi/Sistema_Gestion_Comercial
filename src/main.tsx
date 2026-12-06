import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { QueryClientProvider } from "@tanstack/react-query"
import { createRouter } from "@tanstack/react-router"
import "@fontsource-variable/inter"
import "./index.css"
import { queryClient } from "./api/query"
import { AuthProvider } from "./auth/auth-provider"
import { App } from "./app"
import { routeTree } from "./routeTree.gen"

const router = createRouter({
  routeTree,
  // Precarga el código de una pantalla al pasar el mouse o enfocar su enlace.
  defaultPreload: "intent",
  // `auth` real se inyecta en `RouterProvider`; este valor solo satisface el tipo.
  context: { auth: undefined! },
})

// Registra el router para que `Link`, `navigate` y `redirect` verifiquen las rutas con tipos.
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <App router={router} />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
)
