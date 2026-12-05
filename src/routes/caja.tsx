import { createFileRoute } from "@tanstack/react-router"
import { CashRegisterScreen } from "@/screens/cash-register-screen"

export const Route = createFileRoute("/caja")({
  component: CashRegisterScreen,
})
