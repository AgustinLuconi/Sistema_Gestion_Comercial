import { useState, useEffect } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Badge } from "@/components/ui/badge"
import { Calculator, DollarSign, Percent, TrendingUp, Save, RefreshCw } from "lucide-react"
import { formatCurrency, formatPercent } from "@/lib/format"

export function PricingCalculator() {
  const [formData, setFormData] = useState({
    costPrice: 0,
    additionalCosts: 0,
    freight: 0,
    ivaCompra: 21, // IVA de compra
    percepcionIIBB: 0,
    percepcionGanancias: 0,
    desiredMargin: 35,
    ivaVenta: 21, // IVA de venta
  })

  const [calculations, setCalculations] = useState({
    totalCost: 0,
    basePrice: 0,
    priceWithMargin: 0,
    ivaAmount: 0,
    finalPrice: 0,
    netProfit: 0,
    profitMargin: 0,
  })

  // Cálculos automáticos
  useEffect(() => {
    const {
      costPrice,
      additionalCosts,
      freight,
      ivaCompra,
      percepcionIIBB,
      percepcionGanancias,
      desiredMargin,
      ivaVenta,
    } = formData

    // Costo total (precio de compra + costos adicionales + impuestos de compra)
    const ivaCompraAmount = (costPrice * ivaCompra) / 100
    const percepcionIIBBAmount = (costPrice * percepcionIIBB) / 100
    const percepcionGananciasAmount = (costPrice * percepcionGanancias) / 100

    const totalCost =
      costPrice + additionalCosts + freight + ivaCompraAmount + percepcionIIBBAmount + percepcionGananciasAmount

    // Precio base sin IVA con margen deseado
    const priceWithMargin = totalCost * (1 + desiredMargin / 100)

    // IVA de venta
    const ivaAmount = (priceWithMargin * ivaVenta) / 100

    // Precio final al público
    const finalPrice = priceWithMargin + ivaAmount

    // Ganancia neta (precio con margen - costo total - IVA venta)
    const netProfit = priceWithMargin - totalCost

    // Margen de ganancia real
    const profitMargin = totalCost > 0 ? (netProfit / totalCost) * 100 : 0

    setCalculations({
      totalCost,
      basePrice: costPrice,
      priceWithMargin,
      ivaAmount,
      finalPrice,
      netProfit,
      profitMargin,
    })
  }, [formData])

  const handleInputChange = (field: string, value: number) => {
    setFormData((prev) => ({
      ...prev,
      [field]: value,
    }))
  }

  const handleReset = () => {
    setFormData({
      costPrice: 0,
      additionalCosts: 0,
      freight: 0,
      ivaCompra: 21,
      percepcionIIBB: 0,
      percepcionGanancias: 0,
      desiredMargin: 35,
      ivaVenta: 21,
    })
  }

  const handleSavePrice = () => {
    console.log("Guardando precio calculado:", calculations)
    // Aquí se guardaría el precio calculado
  }

  return (
    <div className="px-4 py-6 md:px-8 md:py-7 space-y-6 overflow-auto h-full">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight tabular tracking-tight text-foreground">Calculadora de precios</h1>
          <p className="text-muted-foreground">Calculá precios de venta con impuestos argentinos</p>
        </div>
        <div className="flex gap-3">
          <Button onClick={handleReset} variant="outline">
            <RefreshCw className="w-4 h-4 mr-2" />
            Limpiar
          </Button>
          <Button onClick={handleSavePrice} className="bg-primary hover:bg-primary/90">
            <Save className="w-4 h-4 mr-2" />
            Guardar precio
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Costos de Compra */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <DollarSign className="w-5 h-5" />
              Costos de compra
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label htmlFor="costPrice">Precio de costo base</Label>
              <Input
                id="costPrice"
                type="number"
                value={formData.costPrice}
                onChange={(e) => handleInputChange("costPrice", Number.parseFloat(e.target.value) || 0)}
                placeholder="0.00"
                className="tabular"
              />
            </div>

            <div>
              <Label htmlFor="additionalCosts">Costos adicionales</Label>
              <Input
                id="additionalCosts"
                type="number"
                value={formData.additionalCosts}
                onChange={(e) => handleInputChange("additionalCosts", Number.parseFloat(e.target.value) || 0)}
                placeholder="0.00"
                className="tabular"
              />
            </div>

            <div>
              <Label htmlFor="freight">Flete/Logística</Label>
              <Input
                id="freight"
                type="number"
                value={formData.freight}
                onChange={(e) => handleInputChange("freight", Number.parseFloat(e.target.value) || 0)}
                placeholder="0.00"
                className="tabular"
              />
            </div>

            <Separator />

            <div>
              <Label htmlFor="ivaCompra">IVA compra (%)</Label>
              <Select
                value={formData.ivaCompra.toString()}
                onValueChange={(value) => handleInputChange("ivaCompra", Number.parseFloat(value))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">0% (Exento)</SelectItem>
                  <SelectItem value="10.5">10.5%</SelectItem>
                  <SelectItem value="21">21%</SelectItem>
                  <SelectItem value="27">27%</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="percepcionIIBB">Percepción IIBB (%)</Label>
              <Input
                id="percepcionIIBB"
                type="number"
                value={formData.percepcionIIBB}
                onChange={(e) => handleInputChange("percepcionIIBB", Number.parseFloat(e.target.value) || 0)}
                placeholder="0.00"
                className="tabular"
                step="0.1"
              />
            </div>

            <div>
              <Label htmlFor="percepcionGanancias">Percepción de Ganancias (%)</Label>
              <Input
                id="percepcionGanancias"
                type="number"
                value={formData.percepcionGanancias}
                onChange={(e) => handleInputChange("percepcionGanancias", Number.parseFloat(e.target.value) || 0)}
                placeholder="0.00"
                className="tabular"
                step="0.1"
              />
            </div>
          </CardContent>
        </Card>

        {/* Margen y Venta */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Percent className="w-5 h-5" />
              Margen y venta
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label htmlFor="desiredMargin">Margen deseado (%)</Label>
              <Input
                id="desiredMargin"
                type="number"
                value={formData.desiredMargin}
                onChange={(e) => handleInputChange("desiredMargin", Number.parseFloat(e.target.value) || 0)}
                placeholder="35"
                className="tabular"
              />
            </div>

            <div>
              <Label htmlFor="ivaVenta">IVA venta (%)</Label>
              <Select
                value={formData.ivaVenta.toString()}
                onValueChange={(value) => handleInputChange("ivaVenta", Number.parseFloat(value))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">0% (Exento)</SelectItem>
                  <SelectItem value="10.5">10.5%</SelectItem>
                  <SelectItem value="21">21%</SelectItem>
                  <SelectItem value="27">27%</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Separator />

            <div className="bg-muted p-4 rounded-lg space-y-3">
              <h3 className="font-semibold text-foreground">Simulación de márgenes</h3>
              {[25, 30, 35, 40, 50].map((margin) => {
                const tempPrice = calculations.totalCost * (1 + margin / 100)
                const tempIva = (tempPrice * formData.ivaVenta) / 100
                const tempFinal = tempPrice + tempIva
                const tempProfit = tempPrice - calculations.totalCost

                return (
                  <div key={margin} className="flex justify-between text-sm">
                    <span>{margin}%:</span>
                    <div className="text-right">
                      <div className="tabular">{formatCurrency(tempFinal)}</div>
                      <div className="text-xs text-muted-foreground">Ganancia: {formatCurrency(tempProfit)}</div>
                    </div>
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>

        {/* Resultado Final */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Calculator className="w-5 h-5" />
              Resultado final
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="bg-info-soft p-4 rounded-lg space-y-3">
              <div className="flex justify-between text-sm">
                <span>Costo base:</span>
                <span className="tabular">{formatCurrency(calculations.basePrice)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span>+ Costos adicionales:</span>
                <span className="tabular">
                  {formatCurrency(formData.additionalCosts + formData.freight)}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span>+ Impuestos compra:</span>
                <span className="tabular">
                  {formatCurrency(
                    (formData.costPrice * formData.ivaCompra) / 100 +
                    (formData.costPrice * formData.percepcionIIBB) / 100 +
                    (formData.costPrice * formData.percepcionGanancias) / 100
                  )}
                </span>
              </div>
              <Separator />
              <div className="flex justify-between font-semibold">
                <span>= Costo total:</span>
                <span className="tabular text-destructive">{formatCurrency(calculations.totalCost)}</span>
              </div>
            </div>

            <div className="bg-success-soft p-4 rounded-lg space-y-3">
              <div className="flex justify-between text-sm">
                <span>Precio + Margen ({formData.desiredMargin}%):</span>
                <span className="tabular">{formatCurrency(calculations.priceWithMargin)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span>+ IVA ({formData.ivaVenta}%):</span>
                <span className="tabular">{formatCurrency(calculations.ivaAmount)}</span>
              </div>
              <Separator />
              <div className="flex justify-between font-semibold text-lg">
                <span>= Precio final:</span>
                <span className="tabular text-success">{formatCurrency(calculations.finalPrice)}</span>
              </div>
            </div>

            <div className="bg-warning-soft p-4 rounded-lg space-y-3">
              <div className="flex justify-between">
                <span className="font-semibold">Ganancia neta:</span>
                <span className="tabular font-semibold text-warning">
                  {formatCurrency(calculations.netProfit)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-semibold">Margen real:</span>
                <Badge className="bg-warning-soft text-warning">
                  <TrendingUp className="w-3 h-3 mr-1" />
                  {formatPercent(calculations.profitMargin, 1)}
                </Badge>
              </div>
            </div>

            <div className="pt-4 space-y-2">
              <div className="text-xs text-muted-foreground space-y-1">
                <div>• Precio sin IVA: {formatCurrency(calculations.priceWithMargin)}</div>
                <div>
                  • ROI:{" "}
                  {formatPercent(
                    calculations.totalCost > 0 ? (calculations.netProfit / calculations.totalCost) * 100 : 0,
                  )}
                </div>
                <div>
                  • Markup:{" "}
                  {formatPercent(
                    calculations.totalCost > 0
                      ? ((calculations.finalPrice - calculations.totalCost) / calculations.totalCost) * 100
                      : 0,
                  )}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Ejemplos de precios competitivos */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base font-semibold text-foreground">Análisis de competitividad</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="text-center p-4 bg-destructive-soft rounded-lg">
              <div className="text-lg font-bold text-destructive">
                {formatCurrency(calculations.finalPrice * 0.9)}
              </div>
              <div className="text-sm text-muted-foreground">Precio agresivo (-10%)</div>
              <div className="text-xs text-destructive">
                Ganancia: {formatCurrency(calculations.netProfit - calculations.finalPrice * 0.1)}
              </div>
            </div>
            <div className="text-center p-4 bg-success-soft rounded-lg border-2 border-success/30">
              <div className="text-lg font-bold text-success">{formatCurrency(calculations.finalPrice)}</div>
              <div className="text-sm text-muted-foreground">Precio calculado</div>
              <div className="text-xs text-success">Ganancia: {formatCurrency(calculations.netProfit)}</div>
            </div>
            <div className="text-center p-4 bg-info-soft rounded-lg">
              <div className="text-lg font-bold text-info">
                {formatCurrency(calculations.finalPrice * 1.1)}
              </div>
              <div className="text-sm text-muted-foreground">Precio premium (+10%)</div>
              <div className="text-xs text-info">
                Ganancia: {formatCurrency(calculations.netProfit + calculations.finalPrice * 0.1)}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
