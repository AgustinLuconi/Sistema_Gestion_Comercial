import { useState, useEffect } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { Save, X, Plus, Trash2, Calculator, Building } from "lucide-react"
import { formatCurrency } from "@/lib/format"

interface PurchaseOrderModalProps {
  order?: any
  isOpen: boolean
  onClose: () => void
}

const suppliers = [
  { id: 1, name: "Dell Technologies", contact: "juan.perez@dell.com", paymentTerms: "30 días" },
  { id: 2, name: "Logitech International", contact: "maria.gonzalez@logitech.com", paymentTerms: "15 días" },
  { id: 3, name: "Canon Inc.", contact: "roberto.silva@canon.com", paymentTerms: "45 días" },
  { id: 4, name: "Samsung Electronics", contact: "ana.martinez@samsung.com", paymentTerms: "30 días" },
]

const availableProducts = [
  { id: 1, name: "Laptop Dell XPS 13", sku: "LAP001", price: 4200, supplier: "Dell Technologies" },
  { id: 2, name: "Mouse Dell", sku: "MOU001", price: 200, supplier: "Dell Technologies" },
  { id: 3, name: "Mouse Logitech MX Master", sku: "MOU003", price: 400, supplier: "Logitech International" },
  { id: 4, name: "Teclado Logitech", sku: "TEC001", price: 250, supplier: "Logitech International" },
  { id: 5, name: "Impresora Canon PIXMA", sku: "IMP005", price: 1780, supplier: "Canon Inc." },
  { id: 6, name: 'Monitor Samsung 24"', sku: "MON012", price: 2250, supplier: "Samsung Electronics" },
]

export function PurchaseOrderModal({ order, isOpen, onClose }: PurchaseOrderModalProps) {
  const [formData, setFormData] = useState({
    orderNumber: "",
    supplierId: "",
    expectedDate: "",
    notes: "",
    items: [],
    ivaRate: 21,
    impuestoGananciasRate: 0,
    percepcionIIBBRate: 0,
    otrosImpuestosRate: 0,
  })

  const [calculations, setCalculations] = useState({
    subtotal: 0,
    iva: 0,
    impuestoGanancias: 0,
    percepcionIIBB: 0,
    otrosImpuestos: 0,
    total: 0,
  })

  const [selectedProduct, setSelectedProduct] = useState("")
  const [productQuantity, setProductQuantity] = useState(1)

  useEffect(() => {
    if (order) {
      setFormData({
        orderNumber: order.orderNumber || "",
        supplierId: order.supplierId || "",
        expectedDate: order.expectedDate || "",
        notes: order.notes || "",
        items: order.items || [],
        ivaRate: order.ivaRate || 21,
        impuestoGananciasRate: order.impuestoGananciasRate || 0,
        percepcionIIBBRate: order.percepcionIIBBRate || 0,
        otrosImpuestosRate: order.otrosImpuestosRate || 0,
      })
    } else {
      // Generar número de orden automático
      const orderNumber = `PO-${new Date().getFullYear()}-${String(Date.now()).slice(-3)}`
      setFormData({
        orderNumber,
        supplierId: "",
        expectedDate: "",
        notes: "",
        items: [],
        ivaRate: 21,
        impuestoGananciasRate: 0,
        percepcionIIBBRate: 0,
        otrosImpuestosRate: 0,
      })
    }
  }, [order])

  // Calcular totales cuando cambien los items o las tasas de impuestos
  useEffect(() => {
    const subtotal = formData.items.reduce((sum, item) => sum + item.total, 0)
    const iva = (subtotal * formData.ivaRate) / 100
    const impuestoGanancias = (subtotal * formData.impuestoGananciasRate) / 100
    const percepcionIIBB = (subtotal * formData.percepcionIIBBRate) / 100
    const otrosImpuestos = (subtotal * formData.otrosImpuestosRate) / 100
    const total = subtotal + iva + impuestoGanancias + percepcionIIBB + otrosImpuestos

    setCalculations({
      subtotal,
      iva,
      impuestoGanancias,
      percepcionIIBB,
      otrosImpuestos,
      total,
    })
  }, [
    formData.items,
    formData.ivaRate,
    formData.impuestoGananciasRate,
    formData.percepcionIIBBRate,
    formData.otrosImpuestosRate,
  ])

  const handleInputChange = (field: string, value: string | number) => {
    setFormData((prev) => ({
      ...prev,
      [field]: value,
    }))
  }

  const handleAddProduct = () => {
    if (!selectedProduct) return

    const product = availableProducts.find((p) => p.id === Number.parseInt(selectedProduct))
    if (!product) return

    const newItem = {
      id: Date.now(),
      productId: product.id,
      product: product.name,
      sku: product.sku,
      quantity: productQuantity,
      unitPrice: product.price,
      total: product.price * productQuantity,
    }

    setFormData((prev) => ({
      ...prev,
      items: [...prev.items, newItem],
    }))

    setSelectedProduct("")
    setProductQuantity(1)
  }

  const handleRemoveItem = (itemId: number) => {
    setFormData((prev) => ({
      ...prev,
      items: prev.items.filter((item) => item.id !== itemId),
    }))
  }

  const handleQuantityChange = (itemId: number, newQuantity: number) => {
    setFormData((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === itemId
          ? {
              ...item,
              quantity: newQuantity,
              total: item.unitPrice * newQuantity,
            }
          : item,
      ),
    }))
  }

  const handleSave = () => {
    console.log("Saving purchase order:", formData)
    onClose()
  }

  const selectedSupplier = suppliers.find((s) => s.id === Number.parseInt(formData.supplierId))
  const filteredProducts = availableProducts.filter((p) => !selectedSupplier || p.supplier === selectedSupplier.name)

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-6xl max-h-[95vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-xl font-semibold">
            {order ? "Editar orden de compra" : "Nueva orden de compra"}
          </DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Información básica */}
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Building className="w-5 h-5" />
                Información de la orden
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="orderNumber">Número de orden</Label>
                  <Input
                    id="orderNumber"
                    value={formData.orderNumber}
                    onChange={(e) => handleInputChange("orderNumber", e.target.value)}
                    className="tabular"
                    disabled
                  />
                </div>
                <div>
                  <Label htmlFor="expectedDate">Fecha esperada</Label>
                  <Input
                    id="expectedDate"
                    type="date"
                    value={formData.expectedDate}
                    onChange={(e) => handleInputChange("expectedDate", e.target.value)}
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="supplier">Proveedor</Label>
                <Select value={formData.supplierId} onValueChange={(value) => handleInputChange("supplierId", value)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Seleccionar proveedor" />
                  </SelectTrigger>
                  <SelectContent>
                    {suppliers.map((supplier) => (
                      <SelectItem key={supplier.id} value={supplier.id.toString()}>
                        <div>
                          <div className="font-medium">{supplier.name}</div>
                          <div className="text-sm text-muted-foreground">{supplier.contact}</div>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selectedSupplier && (
                  <p className="text-sm text-muted-foreground mt-1">
                    Términos de pago: {selectedSupplier.paymentTerms}
                  </p>
                )}
              </div>

              <div>
                <Label htmlFor="notes">Notas</Label>
                <Textarea
                  id="notes"
                  value={formData.notes}
                  onChange={(e) => handleInputChange("notes", e.target.value)}
                  placeholder="Instrucciones especiales, términos adicionales..."
                  rows={3}
                />
              </div>

              {/* Configuración de Impuestos */}
              <div className="space-y-4 pt-4 border-t">
                <h4 className="font-medium">Configuración de impuestos</h4>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="ivaRate">IVA (%)</Label>
                    <Input
                      id="ivaRate"
                      type="number"
                      value={formData.ivaRate}
                      onChange={(e) => handleInputChange("ivaRate", Number.parseFloat(e.target.value) || 0)}
                      className="tabular"
                      step="0.1"
                    />
                  </div>
                  <div>
                    <Label htmlFor="impuestoGananciasRate">Imp. Ganancias (%)</Label>
                    <Input
                      id="impuestoGananciasRate"
                      type="number"
                      value={formData.impuestoGananciasRate}
                      onChange={(e) =>
                        handleInputChange("impuestoGananciasRate", Number.parseFloat(e.target.value) || 0)
                      }
                      className="tabular"
                      step="0.1"
                    />
                  </div>
                  <div>
                    <Label htmlFor="percepcionIIBBRate">Percepción IIBB (%)</Label>
                    <Input
                      id="percepcionIIBBRate"
                      type="number"
                      value={formData.percepcionIIBBRate}
                      onChange={(e) => handleInputChange("percepcionIIBBRate", Number.parseFloat(e.target.value) || 0)}
                      className="tabular"
                      step="0.1"
                    />
                  </div>
                  <div>
                    <Label htmlFor="otrosImpuestosRate">Otros impuestos (%)</Label>
                    <Input
                      id="otrosImpuestosRate"
                      type="number"
                      value={formData.otrosImpuestosRate}
                      onChange={(e) => handleInputChange("otrosImpuestosRate", Number.parseFloat(e.target.value) || 0)}
                      className="tabular"
                      step="0.1"
                    />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Resumen */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Calculator className="w-5 h-5" />
                Resumen
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <div className="flex justify-between text-sm">
                  <span>Subtotal:</span>
                  <span className="tabular">{formatCurrency(calculations.subtotal)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span>IVA ({formData.ivaRate}%):</span>
                  <span className="tabular">{formatCurrency(calculations.iva)}</span>
                </div>
                {formData.impuestoGananciasRate > 0 && (
                  <div className="flex justify-between text-sm">
                    <span>Imp. Ganancias ({formData.impuestoGananciasRate}%):</span>
                    <span className="tabular">{formatCurrency(calculations.impuestoGanancias)}</span>
                  </div>
                )}
                {formData.percepcionIIBBRate > 0 && (
                  <div className="flex justify-between text-sm">
                    <span>Percepción IIBB ({formData.percepcionIIBBRate}%):</span>
                    <span className="tabular">{formatCurrency(calculations.percepcionIIBB)}</span>
                  </div>
                )}
                {formData.otrosImpuestosRate > 0 && (
                  <div className="flex justify-between text-sm">
                    <span>Otros impuestos ({formData.otrosImpuestosRate}%):</span>
                    <span className="tabular">{formatCurrency(calculations.otrosImpuestos)}</span>
                  </div>
                )}
                <Separator />
                <div className="flex justify-between font-semibold">
                  <span>Total:</span>
                  <span className="tabular text-success">{formatCurrency(calculations.total)}</span>
                </div>
              </div>

              <div className="pt-4 space-y-2">
                <div className="text-sm">
                  <span className="text-muted-foreground">Items:</span>
                  <span className="font-semibold ml-2">{formData.items.length}</span>
                </div>
                <div className="text-sm">
                  <span className="text-muted-foreground">Estado:</span>
                  <Badge className="ml-2 bg-muted text-foreground">Borrador</Badge>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Agregar productos */}
          <Card className="lg:col-span-3">
            <CardHeader>
              <CardTitle className="text-lg">Agregar productos</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex gap-4 items-end">
                <div className="flex-1">
                  <Label htmlFor="product">Producto</Label>
                  <Select value={selectedProduct} onValueChange={setSelectedProduct}>
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccionar producto" />
                    </SelectTrigger>
                    <SelectContent>
                      {filteredProducts.map((product) => (
                        <SelectItem key={product.id} value={product.id.toString()}>
                          <div>
                            <div className="font-medium">{product.name}</div>
                            <div className="text-sm text-muted-foreground">
                              {product.sku} - {formatCurrency(product.price)}
                            </div>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="w-24">
                  <Label htmlFor="quantity">Cantidad</Label>
                  <Input
                    id="quantity"
                    type="number"
                    min="1"
                    value={productQuantity}
                    onChange={(e) => setProductQuantity(Number.parseInt(e.target.value) || 1)}
                  />
                </div>
                <Button
                  onClick={handleAddProduct}
                  disabled={!selectedProduct}
                  className="bg-primary hover:bg-primary/90"
                >
                  <Plus className="w-4 h-4 mr-2" />
                  Agregar
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Lista de productos */}
          <Card className="lg:col-span-3">
            <CardHeader>
              <CardTitle className="text-lg">Productos en la orden</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {formData.items.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Producto</TableHead>
                      <TableHead>SKU</TableHead>
                      <TableHead>Cantidad</TableHead>
                      <TableHead>Precio unitario</TableHead>
                      <TableHead>Total</TableHead>
                      <TableHead className="w-16">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {formData.items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="font-medium">{item.product}</TableCell>
                        <TableCell className="font-mono text-sm">{item.sku}</TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={(e) => handleQuantityChange(item.id, Number.parseInt(e.target.value) || 1)}
                            className="w-20"
                          />
                        </TableCell>
                        <TableCell className="tabular">{formatCurrency(item.unitPrice)}</TableCell>
                        <TableCell className="tabular font-semibold">{formatCurrency(item.total)}</TableCell>
                        <TableCell>
                          <Button variant="ghost" size="sm" onClick={() => handleRemoveItem(item.id)}>
                            <Trash2 className="w-4 h-4 text-destructive" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <div className="p-8 text-center text-muted-foreground">
                  <p>No hay productos agregados a esta orden</p>
                  <p className="text-sm">Seleccioná un proveedor y agregá productos arriba</p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Botones de acción */}
        <div className="flex justify-end gap-3 pt-4 border-t">
          <Button variant="outline" onClick={onClose}>
            <X className="w-4 h-4 mr-2" />
            Cancelar
          </Button>
          <Button
            onClick={handleSave}
            className="bg-primary hover:bg-primary/90"
            disabled={formData.items.length === 0}
          >
            <Save className="w-4 h-4 mr-2" />
            {order ? "Actualizar" : "Crear"} Orden
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
