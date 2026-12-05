import type React from "react"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { Calculator, Package, DollarSign, Percent } from "lucide-react"

const categories = ["Computadoras", "Monitores", "Periféricos", "Impresoras", "Accesorios"]
const suppliers = ["Dell Technologies", "Samsung Electronics", "Logitech International", "Corsair Gaming", "Canon Inc."]

interface ProductModalProps {
  product?: any
  isOpen: boolean
  onClose: () => void
}

export function ProductModal({ product, isOpen, onClose }: ProductModalProps) {
  const [formData, setFormData] = useState({
    name: "",
    sku: "",
    category: "",
    supplier: "",
    description: "",
    costPrice: "",
    stock: "",
    minStock: "",
    maxStock: "",
    status: "active",
  })

  const [taxData, setTaxData] = useState({
    iva: "21",
    ganancias: "0",
    iibb: "0",
    otros: "0",
    markup: "35",
  })

  const [calculations, setCalculations] = useState({
    totalTaxes: 0,
    salePrice: 0,
    profit: 0,
    profitMargin: 0,
  })

  useEffect(() => {
    if (product) {
      setFormData({
        name: product.name || "",
        sku: product.sku || "",
        category: product.category || "",
        supplier: product.supplier || "",
        description: product.description || "",
        costPrice: product.costPrice?.toString() || "",
        stock: product.stock?.toString() || "",
        minStock: product.minStock?.toString() || "",
        maxStock: product.maxStock?.toString() || "",
        status: product.status || "active",
      })
    } else {
      setFormData({
        name: "",
        sku: "",
        category: "",
        supplier: "",
        description: "",
        costPrice: "",
        stock: "",
        minStock: "",
        maxStock: "",
        status: "active",
      })
    }
  }, [product])

  useEffect(() => {
    const costPrice = Number.parseFloat(formData.costPrice) || 0
    const iva = Number.parseFloat(taxData.iva) || 0
    const ganancias = Number.parseFloat(taxData.ganancias) || 0
    const iibb = Number.parseFloat(taxData.iibb) || 0
    const otros = Number.parseFloat(taxData.otros) || 0
    const markup = Number.parseFloat(taxData.markup) || 0

    const totalTaxes = iva + ganancias + iibb + otros
    const taxAmount = (costPrice * totalTaxes) / 100
    const costWithTaxes = costPrice + taxAmount
    const salePrice = costWithTaxes * (1 + markup / 100)
    const profit = salePrice - costPrice
    const profitMargin = costPrice > 0 ? (profit / salePrice) * 100 : 0

    setCalculations({
      totalTaxes,
      salePrice,
      profit,
      profitMargin,
    })
  }, [formData.costPrice, taxData])

  const handleInputChange = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }))
  }

  const handleTaxChange = (field: string, value: string) => {
    setTaxData((prev) => ({ ...prev, [field]: value }))
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    console.log("Guardando producto:", { ...formData, ...taxData, ...calculations })
    onClose()
  }

  const generateSKU = () => {
    const prefix = formData.category.substring(0, 3).toUpperCase()
    const random = Math.floor(Math.random() * 1000)
      .toString()
      .padStart(3, "0")
    const sku = `${prefix}-${random}`
    handleInputChange("sku", sku)
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold text-foreground">
            {product ? "Editar Producto" : "Nuevo Producto"}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Información básica */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-foreground">
                  <Package className="w-5 h-5" />
                  Información Básica
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label htmlFor="name" className="text-foreground">
                    Nombre del Producto *
                  </Label>
                  <Input
                    id="name"
                    value={formData.name}
                    onChange={(e) => handleInputChange("name", e.target.value)}
                    placeholder="Ej: Laptop Dell XPS 13"
                    required
                  />
                </div>

                <div>
                  <Label htmlFor="sku" className="text-foreground">
                    SKU *
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      id="sku"
                      value={formData.sku}
                      onChange={(e) => handleInputChange("sku", e.target.value)}
                      placeholder="Ej: DELL-XPS13-001"
                      required
                    />
                    <Button type="button" variant="outline" onClick={generateSKU}>
                      Generar
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="category" className="text-foreground">
                      Categoría *
                    </Label>
                    <Select value={formData.category} onValueChange={(value) => handleInputChange("category", value)}>
                      <SelectTrigger>
                        <SelectValue placeholder="Seleccionar categoría" />
                      </SelectTrigger>
                      <SelectContent>
                        {categories.map((category) => (
                          <SelectItem key={category} value={category}>
                            {category}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label htmlFor="supplier" className="text-foreground">
                      Proveedor *
                    </Label>
                    <Select value={formData.supplier} onValueChange={(value) => handleInputChange("supplier", value)}>
                      <SelectTrigger>
                        <SelectValue placeholder="Seleccionar proveedor" />
                      </SelectTrigger>
                      <SelectContent>
                        {suppliers.map((supplier) => (
                          <SelectItem key={supplier} value={supplier}>
                            {supplier}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div>
                  <Label htmlFor="description" className="text-foreground">
                    Descripción
                  </Label>
                  <Textarea
                    id="description"
                    value={formData.description}
                    onChange={(e) => handleInputChange("description", e.target.value)}
                    placeholder="Descripción detallada del producto..."
                    rows={3}
                  />
                </div>

                <div>
                  <Label htmlFor="status" className="text-foreground">
                    Estado
                  </Label>
                  <Select value={formData.status} onValueChange={(value) => handleInputChange("status", value)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Activo</SelectItem>
                      <SelectItem value="inactive">Inactivo</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </CardContent>
            </Card>

            {/* Precios e Impuestos */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-foreground">
                  <Calculator className="w-5 h-5" />
                  Precios e Impuestos
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label htmlFor="costPrice" className="text-foreground">
                    Precio de Costo *
                  </Label>
                  <div className="relative">
                    <DollarSign className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
                    <Input
                      id="costPrice"
                      type="number"
                      value={formData.costPrice}
                      onChange={(e) => handleInputChange("costPrice", e.target.value)}
                      placeholder="0.00"
                      className="pl-10"
                      required
                    />
                  </div>
                </div>

                <Separator />

                <div className="space-y-3">
                  <h4 className="font-medium text-foreground flex items-center gap-2">
                    <Percent className="w-4 h-4" />
                    Impuestos
                  </h4>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="iva" className="text-sm text-foreground">
                        IVA (%)
                      </Label>
                      <Input
                        id="iva"
                        type="number"
                        value={taxData.iva}
                        onChange={(e) => handleTaxChange("iva", e.target.value)}
                        placeholder="21"
                        step="0.01"
                      />
                    </div>
                    <div>
                      <Label htmlFor="ganancias" className="text-sm text-foreground">
                        Ganancias (%)
                      </Label>
                      <Input
                        id="ganancias"
                        type="number"
                        value={taxData.ganancias}
                        onChange={(e) => handleTaxChange("ganancias", e.target.value)}
                        placeholder="0"
                        step="0.01"
                      />
                    </div>
                    <div>
                      <Label htmlFor="iibb" className="text-sm text-foreground">
                        IIBB (%)
                      </Label>
                      <Input
                        id="iibb"
                        type="number"
                        value={taxData.iibb}
                        onChange={(e) => handleTaxChange("iibb", e.target.value)}
                        placeholder="0"
                        step="0.01"
                      />
                    </div>
                    <div>
                      <Label htmlFor="otros" className="text-sm text-foreground">
                        Otros (%)
                      </Label>
                      <Input
                        id="otros"
                        type="number"
                        value={taxData.otros}
                        onChange={(e) => handleTaxChange("otros", e.target.value)}
                        placeholder="0"
                        step="0.01"
                      />
                    </div>
                  </div>
                </div>

                <Separator />

                <div>
                  <Label htmlFor="markup" className="text-foreground">
                    Margen de Ganancia (%)
                  </Label>
                  <Input
                    id="markup"
                    type="number"
                    value={taxData.markup}
                    onChange={(e) => handleTaxChange("markup", e.target.value)}
                    placeholder="35"
                    step="0.01"
                  />
                </div>

                {/* Cálculos automáticos */}
                <div className="bg-muted/50 p-4 rounded-lg space-y-2">
                  <h4 className="font-medium text-foreground">Cálculos Automáticos</h4>
                  <div className="space-y-1 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Total Impuestos:</span>
                      <span className="font-medium text-foreground">{calculations.totalTaxes.toFixed(2)}%</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Precio de Venta:</span>
                      <span className="font-semibold text-green-600 dark:text-green-400">
                        ${calculations.salePrice.toLocaleString("es-AR", { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Ganancia:</span>
                      <span className="font-medium text-foreground">
                        ${calculations.profit.toLocaleString("es-AR", { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Margen Real:</span>
                      <span className="font-medium text-foreground">{calculations.profitMargin.toFixed(2)}%</span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Inventario */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-foreground">
                <Package className="w-5 h-5" />
                Control de Inventario
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <Label htmlFor="stock" className="text-foreground">
                    Stock Actual *
                  </Label>
                  <Input
                    id="stock"
                    type="number"
                    value={formData.stock}
                    onChange={(e) => handleInputChange("stock", e.target.value)}
                    placeholder="0"
                    min="0"
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="minStock" className="text-foreground">
                    Stock Mínimo *
                  </Label>
                  <Input
                    id="minStock"
                    type="number"
                    value={formData.minStock}
                    onChange={(e) => handleInputChange("minStock", e.target.value)}
                    placeholder="5"
                    min="0"
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="maxStock" className="text-foreground">
                    Stock Máximo
                  </Label>
                  <Input
                    id="maxStock"
                    type="number"
                    value={formData.maxStock}
                    onChange={(e) => handleInputChange("maxStock", e.target.value)}
                    placeholder="100"
                    min="0"
                  />
                </div>
              </div>

              {formData.stock && formData.minStock && (
                <div className="mt-4">
                  {Number.parseInt(formData.stock) <= Number.parseInt(formData.minStock) ? (
                    <Badge variant="destructive">Stock Bajo - Requiere Reposición</Badge>
                  ) : (
                    <Badge className="bg-green-100 text-green-800 hover:bg-green-100 dark:bg-green-900 dark:text-green-200">
                      Stock Normal
                    </Badge>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Botones */}
          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" className="bg-green-500 hover:bg-green-600">
              {product ? "Actualizar Producto" : "Crear Producto"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
