import { createFileRoute } from "@tanstack/react-router"
import { EnhancedDashboard } from "@/screens/enhanced-dashboard"

export const Route = createFileRoute("/dashboard")({
  component: EnhancedDashboard,
})
