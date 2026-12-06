import { createFileRoute } from "@tanstack/react-router"
import { ReportsScreen } from "@/screens/reports-screen"

export const Route = createFileRoute("/_app/reportes")({
  component: ReportsScreen,
})
