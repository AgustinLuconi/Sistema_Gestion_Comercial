import { useState, useEffect } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Save, X, Package, AlertTriangle, CheckCircle } from "lucide-react"

interface ReceiveOrderModalProps {
  order?: any
  isOpen: boolean
  onClose: () => void
}

export function ReceiveOrderModal({ order, isOpen, onClose }: ReceiveOrderModalProps) {
  const [receivedItems, setReceivedItems] = useState([])
  const [notes, setNotes] = useState("")
  const [receiveDate, setReceiveDate] = useState(new Date().toISOString().split("T")[0])

  useEffect(() => {
    if (order?.items) {
      setReceivedItems(
        order.items.map((item) => ({
          ...item,
          receivedQuantity: 0,
          isReceived: false,
          condition: "good", // good, damaged, missing
          notes: "",
        })),
      )
    }
  }, [order])

  const handleQuantityChange = (itemId: number, receivedQuantity: number) => {
    setReceivedItems((prev) =>
      prev.map((item) =>
        item.id === itemId
          ? {
              ...item,
              receivedQuantity: Math.max(0, Math.min(receivedQuantity, item.quantity)),
              isReceived: receivedQuantity > 0,
            }
          : item,
      ),
    )
  }

  const handleConditionChange = (itemId: number, condition: string) => {
    setReceivedItems((prev) => prev.map((item) => (item.id === itemId ? { ...item, condition } : item)))
  }

  const handleItemNotesChange = (itemId: number, itemNotes: string) => {
    setReceivedItems((prev) => prev.map((item) => (item.id === itemId ? { ...item, notes: itemNotes } : item)))
  }

  const handleReceiveAll = () => {
    setReceivedItems((prev) =>
      prev.map((item) => ({
        ...item,
        receivedQuantity: item.quantity,
        isReceived: true,
      })),
    )
  }

  const handleSave = () => {
    const receiptData = {
      orderId: order.id,
      receiveDate,
      items: receivedItems.filter((item) => item.isReceived),
      notes,
      totalReceived: receivedItems.filter((item) => item.isReceived).length,
      isComplete: receivedItems.every((item) => item.receivedQuantity === item.quantity),
    }

    console.log("Saving receipt:", receiptData)
    onClose()
  }

  if (!order) return null

  const totalItems = receivedItems.length
  const receivedCount = receivedItems.filter((item) => item.isReceived).length
  const isPartialReceipt = receivedCount > 0 && receivedCount < totalItems
  const isCompleteReceipt = receivedCount === totalItems && totalItems > 0

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-5xl max-h-[95vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-xl font-semibold text-foreground">Recibir productos</DialogTitle>
          <div className="flex items-center gap-4 text-sm text-muted-foreground">
            <span>Orden: {order.orderNumber}</span>
            <span>Proveedor: {order.supplier}</span>
          </div>
        </DialogHeader>

        <div className="space-y-6">
          {/* Información de recepción */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="lg:col-span-2">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-lg flex items-center gap-2">
                    <Package className="w-5 h-5" />
                    Información de recepción
                  </CardTitle>
                  <Button onClick={handleReceiveAll} variant="outline" size="sm">
                    Recibir todo
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="receiveDate">Fecha de recepción</Label>
                    <Input
                      id="receiveDate"
                      type="date"
                      value={receiveDate}
                      onChange={(e) => setReceiveDate(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="notes">Notas de recepción</Label>
                  <Textarea
                    id="notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Observaciones sobre la recepción, daños, faltantes..."
                    rows={3}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Resumen</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-3">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Total de ítems:</span>
                    <span className="font-semibold">{totalItems}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Recibidos:</span>
                    <span className="font-semibold text-success">{receivedCount}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Pendientes:</span>
                    <span className="font-semibold text-warning">{totalItems - receivedCount}</span>
                  </div>
                </div>

                {isPartialReceipt && (
                  <div className="p-3 bg-warning-soft border border-warning/30 rounded-lg">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-warning" />
                      <span className="text-sm font-medium text-warning">Recepción parcial</span>
                    </div>
                    <p className="text-xs text-warning mt-1">
                      Algunos productos no han sido recibidos completamente
                    </p>
                  </div>
                )}

                {isCompleteReceipt && (
                  <div className="p-3 bg-success-soft border border-success/30 rounded-lg">
                    <div className="flex items-center gap-2">
                      <CheckCircle className="w-4 h-4 text-success" />
                      <span className="text-sm font-medium text-success">Recepción completa</span>
                    </div>
                    <p className="text-xs text-success mt-1">Todos los productos han sido recibidos</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Lista de productos */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Productos a recibir</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Producto</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>Ordenado</TableHead>
                    <TableHead>Recibido</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead>Notas</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {receivedItems.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-medium">{item.product}</TableCell>
                      <TableCell className="font-mono text-sm">{item.sku}</TableCell>
                      <TableCell className="tabular">{item.quantity}</TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          max={item.quantity}
                          value={item.receivedQuantity}
                          onChange={(e) => handleQuantityChange(item.id, Number.parseInt(e.target.value) || 0)}
                          className="w-20"
                        />
                      </TableCell>
                      <TableCell>
                        <select
                          value={item.condition}
                          onChange={(e) => handleConditionChange(item.id, e.target.value)}
                          className="text-sm border rounded px-2 py-1"
                        >
                          <option value="good">Bueno</option>
                          <option value="damaged">Dañado</option>
                          <option value="missing">Faltante</option>
                        </select>
                      </TableCell>
                      <TableCell>
                        <Input
                          placeholder="Observaciones..."
                          value={item.notes}
                          onChange={(e) => handleItemNotesChange(item.id, e.target.value)}
                          className="w-32 text-xs"
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>

        {/* Botones de acción */}
        <div className="flex justify-end gap-3 pt-4 border-t">
          <Button variant="outline" onClick={onClose}>
            <X className="w-4 h-4 mr-2" />
            Cancelar
          </Button>
          <Button onClick={handleSave} className="bg-primary hover:bg-primary/90" disabled={receivedCount === 0}>
            <Save className="w-4 h-4 mr-2" />
            Confirmar recepción
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
