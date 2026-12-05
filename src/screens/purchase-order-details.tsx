import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Separator } from "@/components/ui/separator"
import { FileText, Building, Package, Clock, CheckCircle, Download, Send, Edit } from "lucide-react"
import { formatCurrency, formatDate } from "@/lib/format"

interface PurchaseOrderDetailsProps {
  order?: any
  isOpen: boolean
  onClose: () => void
}

const statusConfig = {
  draft: { label: "Borrador", color: "bg-muted text-foreground", icon: Edit },
  pending_approval: { label: "Pendiente aprobación", color: "bg-warning-soft text-warning", icon: Clock },
  approved: { label: "Aprobada", color: "bg-info-soft text-info", icon: CheckCircle },
  sent: { label: "Enviada", color: "bg-violet-soft text-violet", icon: Send },
  confirmed: { label: "Confirmada", color: "bg-violet-soft text-violet", icon: FileText },
  in_transit: { label: "En tránsito", color: "bg-warning-soft text-warning", icon: Package },
  partially_received: { label: "Recibida parcial", color: "bg-info-soft text-info", icon: Package },
  delivered: { label: "Entregada", color: "bg-success-soft text-success", icon: CheckCircle },
  cancelled: { label: "Cancelada", color: "bg-destructive-soft text-destructive", icon: Edit },
}

const orderHistory = [
  { date: "2024-01-10 09:00", action: "Orden creada", user: "Admin", status: "draft" },
  { date: "2024-01-10 14:30", action: "Enviada para aprobación", user: "Admin", status: "pending_approval" },
  { date: "2024-01-11 10:15", action: "Orden aprobada", user: "Supervisor", status: "approved" },
  { date: "2024-01-11 16:45", action: "Enviada al proveedor", user: "Admin", status: "sent" },
  { date: "2024-01-12 08:20", action: "Confirmada por proveedor", user: "Sistema", status: "confirmed" },
  { date: "2024-01-15 12:00", action: "En tránsito", user: "Sistema", status: "in_transit" },
  { date: "2024-01-18 14:30", action: "Productos recibidos", user: "Almacén", status: "delivered" },
]

export function PurchaseOrderDetails({ order, isOpen, onClose }: PurchaseOrderDetailsProps) {
  if (!order) return null

  const config = statusConfig[order.status] || statusConfig.draft
  const StatusIcon = config.icon

  const subtotal = order.items?.reduce((sum, item) => sum + item.total, 0) || 0
  const tax = subtotal * 0.16
  const total = subtotal + tax

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-5xl max-h-[95vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between">
            <DialogTitle className="text-xl font-semibold text-foreground">Detalles de orden de compra</DialogTitle>
            <div className="flex gap-2">
              <Button variant="outline" size="sm">
                <Download className="w-4 h-4 mr-2" />
                PDF
              </Button>
              <Button variant="outline" size="sm">
                <Send className="w-4 h-4 mr-2" />
                Enviar
              </Button>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-6">
          {/* Información principal */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <FileText className="w-5 h-5" />
                  Información de la orden
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-sm text-muted-foreground">Número de orden</p>
                    <p className="font-mono font-semibold">{order.orderNumber}</p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Estado</p>
                    <Badge className={`${config.color} hover:${config.color} flex items-center gap-1 w-fit`}>
                      <StatusIcon className="w-3 h-3" />
                      {config.label}
                    </Badge>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Fecha de creación</p>
                    <p className="font-medium">{formatDate(order.createdDate)}</p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Fecha esperada</p>
                    <p className="font-medium">{formatDate(order.expectedDate)}</p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Creado por</p>
                    <p className="font-medium">{order.createdBy}</p>
                  </div>
                  {order.deliveredDate && (
                    <div>
                      <p className="text-sm text-muted-foreground">Fecha de entrega</p>
                      <p className="font-medium text-success">{formatDate(order.deliveredDate)}</p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Building className="w-5 h-5" />
                  Proveedor
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div>
                  <p className="font-semibold text-foreground">{order.supplier}</p>
                  <p className="text-sm text-muted-foreground">{order.supplierContact}</p>
                </div>
                <Separator />
                <div className="space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Items:</span>
                    <span className="font-medium">{order.itemsCount}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Total:</span>
                    <span className="font-semibold text-success">{formatCurrency(order.totalAmount)}</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Productos */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Package className="w-5 h-5" />
                Productos ordenados
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Producto</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>Cantidad</TableHead>
                    <TableHead>Precio unitario</TableHead>
                    <TableHead>Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {order.items?.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-medium">{item.product}</TableCell>
                      <TableCell className="font-mono text-sm">{item.sku}</TableCell>
                      <TableCell className="tabular">{item.quantity}</TableCell>
                      <TableCell className="tabular">{formatCurrency(item.unitPrice)}</TableCell>
                      <TableCell className="tabular font-semibold">{formatCurrency(item.total)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              <div className="p-4 border-t bg-muted">
                <div className="flex justify-end">
                  <div className="w-64 space-y-2">
                    <div className="flex justify-between text-sm">
                      <span>Subtotal:</span>
                      <span className="tabular">{formatCurrency(subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span>IVA (16%):</span>
                      <span className="tabular">{formatCurrency(tax)}</span>
                    </div>
                    <Separator />
                    <div className="flex justify-between font-semibold">
                      <span>Total:</span>
                      <span className="tabular text-success">{formatCurrency(total)}</span>
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Historial */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Clock className="w-5 h-5" />
                Historial de la orden
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {orderHistory.map((entry, index) => (
                  <div key={index} className="flex items-start gap-4">
                    <div className="w-2 h-2 bg-info rounded-full mt-2 shrink-0" />
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <p className="font-medium text-foreground">{entry.action}</p>
                        <p className="text-sm text-muted-foreground">{formatDate(entry.date)}</p>
                      </div>
                      <p className="text-sm text-muted-foreground">Por: {entry.user}</p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex justify-end pt-4 border-t">
          <Button onClick={onClose}>Cerrar</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
