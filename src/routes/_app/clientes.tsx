import { createFileRoute } from "@tanstack/react-router"
import { CustomersScreen } from "@/screens/customers-screen"

export const Route = createFileRoute("/_app/clientes")({
  component: CustomersScreen,
})
