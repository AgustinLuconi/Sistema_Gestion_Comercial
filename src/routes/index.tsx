import { createFileRoute, redirect } from "@tanstack/react-router"

// La raíz no tiene pantalla propia: lleva al Dashboard.
export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard", replace: true })
  },
})
