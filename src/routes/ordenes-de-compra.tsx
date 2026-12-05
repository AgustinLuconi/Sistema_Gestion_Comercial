import { createFileRoute } from "@tanstack/react-router"
import { PurchaseOrdersScreen } from "@/screens/purchase-orders-screen"

export const Route = createFileRoute("/ordenes-de-compra")({
  component: PurchaseOrdersScreen,
})
