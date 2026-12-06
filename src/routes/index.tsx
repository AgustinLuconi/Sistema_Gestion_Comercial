import { createFileRoute, redirect } from "@tanstack/react-router"
import { firstAllowedPath } from "@/auth/access"

// La raíz no tiene pantalla propia: lleva a la primera pantalla que el rol puede ver.
export const Route = createFileRoute("/")({
  beforeLoad: ({ context }) => {
    const path = context.auth.me ? firstAllowedPath(context.auth.me.permissions) : null
    throw redirect({ to: path ?? "/login", replace: true })
  },
})
