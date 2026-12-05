import { createFileRoute } from "@tanstack/react-router"
import { CustomersScreen } from "@/screens/customers-screen"

export const Route = createFileRoute("/clientes")({
  component: CustomersScreen,
})
