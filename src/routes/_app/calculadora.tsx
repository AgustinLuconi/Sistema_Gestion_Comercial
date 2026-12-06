import { createFileRoute } from "@tanstack/react-router"
import { PricingCalculator } from "@/screens/pricing-calculator"

export const Route = createFileRoute("/_app/calculadora")({
  component: PricingCalculator,
})
