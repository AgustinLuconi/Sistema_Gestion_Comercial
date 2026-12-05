import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { RouterProvider, createRouter } from "@tanstack/react-router"
import "@fontsource-variable/inter"
import "./index.css"
import { routeTree } from "./routeTree.gen"

const router = createRouter({
  routeTree,
  // Precarga el código de una pantalla al pasar el mouse o enfocar su enlace.
  defaultPreload: "intent",
})

// Registra el router para que `Link`, `navigate` y `redirect` verifiquen las rutas con tipos.
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
