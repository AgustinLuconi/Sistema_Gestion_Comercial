import { createFileRoute } from "@tanstack/react-router"
import { PricingCalculator } from "@/screens/pricing-calculator"

export const Route = createFileRoute("/calculadora")({
  component: PricingCalculator,
})
