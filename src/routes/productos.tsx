import { createFileRoute } from "@tanstack/react-router"
import { ProductsScreen } from "@/screens/products-screen"

export const Route = createFileRoute("/productos")({
  component: ProductsScreen,
})
