import { createFileRoute } from "@tanstack/react-router"
import { SuppliersScreen } from "@/screens/suppliers-screen"

export const Route = createFileRoute("/proveedores")({
  component: SuppliersScreen,
})
