import { createFileRoute } from "@tanstack/react-router"
import { CashRegisterScreen } from "@/screens/cash-register-screen"

export const Route = createFileRoute("/_app/caja")({
  component: CashRegisterScreen,
})
