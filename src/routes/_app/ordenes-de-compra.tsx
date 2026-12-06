import { createFileRoute } from "@tanstack/react-router"
import { PurchaseOrdersScreen } from "@/screens/purchase-orders-screen"

export const Route = createFileRoute("/_app/ordenes-de-compra")({
  component: PurchaseOrdersScreen,
})
