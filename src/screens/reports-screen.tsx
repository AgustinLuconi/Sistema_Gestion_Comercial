import { useState, useMemo } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
} from "recharts"
import { TrendingUp, Package, DollarSign, AlertTriangle, Download } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
} from "@/components/ui/dialog"
import { DatePickerWithRange } from "@/components/ui/date-range-picker"
import { Checkbox } from "@/components/ui/checkbox"

// Datos de ejemplo para los reportes
const inventoryData = [
  { month: "Ene", stockValue: 2400000, products: 1200, lowStock: 15 },
  { month: "Feb", stockValue: 2600000, products: 1250, lowStock: 12 },
  { month: "Mar", stockValue: 2800000, products: 1300, lowStock: 8 },
  { month: "Abr", stockValue: 2750000, products: 1280, lowStock: 10 },
  { month: "May", stockValue: 2900000, products: 1350, lowStock: 6 },
  { month: "Jun", stockValue: 3100000, products: 1400, lowStock: 4 },
]

const salesData = [
  { month: "Ene", revenue: 850000, profit: 180000, orders: 245 },
  { month: "Feb", revenue: 920000, profit: 195000, orders: 268 },
  { month: "Mar", revenue: 1100000, profit: 235000, orders: 312 },
  { month: "Abr", revenue: 980000, profit: 210000, orders: 289 },
  { month: "May", revenue: 1250000, profit: 275000, orders: 356 },
  { month: "Jun", revenue: 1400000, profit: 315000, orders: 398 },
]

const topProductsData = [
  { name: "Laptop Dell XPS", sales: 145, revenue: 261000 },
  { name: 'Monitor Samsung 24"', sales: 132, revenue: 59400 },
  { name: "Mouse Logitech", sales: 298, revenue: 35760 },
  { name: "Teclado Corsair", sales: 87, revenue: 19140 },
  { name: "Impresora Canon", sales: 76, revenue: 21280 },
]

const categoryData = [
  { name: "Computadoras", value: 35, color: "#4CAF50" },
  { name: "Periféricos", value: 28, color: "#2196F3" },
  { name: "Impresoras", value: 18, color: "#FF9800" },
  { name: "Accesorios", value: 12, color: "#9C27B0" },
  { name: "Otros", value: 7, color: "#607D8B" },
]

const lowStockProducts = [
  { name: "Laptop Dell XPS 13", current: 2, minimum: 5, status: "critical" },
  { name: "Mouse Logitech MX", current: 1, minimum: 10, status: "critical" },
  { name: "Teclado Mecánico", current: 3, minimum: 8, status: "warning" },
  { name: 'Monitor LG 27"', current: 4, minimum: 6, status: "warning" },
]

export function ReportsScreen() {
  const [dateRange, setDateRange] = useState({
    from: new Date(2024, 0, 1),
    to: new Date(),
  })
  const [selectedPeriod, setSelectedPeriod] = useState("6months")
  const [selectedMetrics, setSelectedMetrics] = useState(["revenue", "profit", "orders"])
  const [isExporting, setIsExporting] = useState(false)
  const [customDateRange, setCustomDateRange] = useState<{ from: Date | undefined; to: Date | undefined }>({
    from: undefined,
    to: undefined,
  })

  const totalRevenue = salesData.reduce((sum, item) => sum + item.revenue, 0)
  const totalProfit = salesData.reduce((sum, item) => sum + item.profit, 0)
  const currentStockValue = inventoryData[inventoryData.length - 1]?.stockValue || 0
  const profitMargin = ((totalProfit / totalRevenue) * 100).toFixed(1)

  const handleExportReport = async (format: "pdf" | "excel" | "csv") => {
    setIsExporting(true)

    // Simular proceso de exportación
    await new Promise((resolve) => setTimeout(resolve, 2000))

    const fileName = `reporte_${selectedPeriod}_${new Date().toISOString().split("T")[0]}`

    if (format === "csv") {
      const csvContent = [
        ["Mes", "Ingresos", "Ganancia", "Órdenes"].join(","),
        ...salesData.map((item) => [item.month, item.revenue, item.profit, item.orders].join(",")),
      ].join("\n")

      const blob = new Blob([csvContent], { type: "text/csv" })
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `${fileName}.csv`
      a.click()
      window.URL.revokeObjectURL(url)
    }

    setIsExporting(false)
  }

  const filteredSalesData = useMemo(() => {
    if (!customDateRange.from || !customDateRange.to) {
      return salesData
    }

    return salesData.filter((item) => {
      // Aquí iría la lógica real de filtrado por fechas
      return true
    })
  }, [customDateRange, salesData])

  return (
    <div className="p-6 space-y-6 overflow-auto h-full">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-slate-800 dark:text-slate-200">Reportes</h1>
        <div className="flex items-center gap-3">
          <Select value={selectedPeriod} onValueChange={setSelectedPeriod}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1month">Último mes</SelectItem>
              <SelectItem value="3months">Últimos 3 meses</SelectItem>
              <SelectItem value="6months">Últimos 6 meses</SelectItem>
              <SelectItem value="1year">Último año</SelectItem>
            </SelectContent>
          </Select>
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline" className="flex items-center gap-2 bg-transparent" disabled={isExporting}>
                <Download className="w-4 h-4" />
                {isExporting ? "Exportando..." : "Exportar"}
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>Exportar Reportes</DialogTitle>
                <DialogDescription>Selecciona el formato y las métricas que deseas exportar</DialogDescription>
              </DialogHeader>
              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Rango de fechas personalizado</label>
                  <DatePickerWithRange date={customDateRange} setDate={setCustomDateRange} className="w-full" />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">Métricas a incluir</label>
                  <div className="space-y-2">
                    {[
                      { id: "revenue", label: "Ingresos" },
                      { id: "profit", label: "Ganancia" },
                      { id: "orders", label: "Órdenes" },
                      { id: "inventory", label: "Inventario" },
                    ].map((metric) => (
                      <div key={metric.id} className="flex items-center space-x-2">
                        <Checkbox
                          id={metric.id}
                          checked={selectedMetrics.includes(metric.id)}
                          onCheckedChange={(checked) => {
                            if (checked) {
                              setSelectedMetrics([...selectedMetrics, metric.id])
                            } else {
                              setSelectedMetrics(selectedMetrics.filter((m) => m !== metric.id))
                            }
                          }}
                        />
                        <label htmlFor={metric.id} className="text-sm">
                          {metric.label}
                        </label>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex gap-2">
                  <Button
                    onClick={() => handleExportReport("csv")}
                    disabled={isExporting || selectedMetrics.length === 0}
                    className="flex-1"
                  >
                    Exportar CSV
                  </Button>
                  <Button
                    onClick={() => handleExportReport("pdf")}
                    disabled={isExporting || selectedMetrics.length === 0}
                    variant="outline"
                    className="flex-1"
                  >
                    Exportar PDF
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Métricas principales */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <Card className="border-l-4 border-l-green-500">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-600 dark:text-slate-400">Ingresos Totales</CardTitle>
            <DollarSign className="h-4 w-4 text-green-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">${totalRevenue.toLocaleString()}</div>
            <div className="flex items-center text-xs text-slate-600 dark:text-slate-400">
              <TrendingUp className="w-3 h-3 mr-1 text-green-500" />
              +12.5% vs período anterior
            </div>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-blue-500">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-600 dark:text-slate-400">Ganancia Total</CardTitle>
            <TrendingUp className="h-4 w-4 text-blue-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-600">${totalProfit.toLocaleString()}</div>
            <div className="flex items-center text-xs text-slate-600 dark:text-slate-400">Margen: {profitMargin}%</div>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-slate-500">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-600 dark:text-slate-400">Valor Inventario</CardTitle>
            <Package className="h-4 w-4 text-slate-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-600 dark:text-slate-400">
              ${currentStockValue.toLocaleString()}
            </div>
            <div className="flex items-center text-xs text-slate-600 dark:text-slate-400">
              <TrendingUp className="w-3 h-3 mr-1 text-green-500" />
              +8.2% vs mes anterior
            </div>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-red-500">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-600 dark:text-slate-400">
              Productos Bajo Stock
            </CardTitle>
            <AlertTriangle className="h-4 w-4 text-red-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-600">{lowStockProducts.length}</div>
            <div className="flex items-center text-xs text-slate-600 dark:text-slate-400">Requieren reposición</div>
          </CardContent>
        </Card>
      </div>

      {/* Tabs para diferentes tipos de reportes */}
      <Tabs defaultValue="sales" className="space-y-6">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="sales">Ventas</TabsTrigger>
          <TabsTrigger value="inventory">Inventario</TabsTrigger>
          <TabsTrigger value="products">Productos</TabsTrigger>
          <TabsTrigger value="analysis">Análisis</TabsTrigger>
        </TabsList>

        {/* Reporte de Ventas */}
        <TabsContent value="sales" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-slate-800 dark:text-slate-200">
                  Tendencia de Ingresos
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <AreaChart data={filteredSalesData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="month" />
                    <YAxis tickFormatter={(value) => `$${value / 1000}k`} />
                    <Tooltip formatter={(value) => [`$${value.toLocaleString()}`, "Ingresos"]} />
                    <Area type="monotone" dataKey="revenue" stroke="#4CAF50" fill="#4CAF50" fillOpacity={0.3} />
                  </AreaChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-slate-800 dark:text-slate-200">
                  Ingresos vs Ganancia
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={filteredSalesData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="month" />
                    <YAxis tickFormatter={(value) => `$${value / 1000}k`} />
                    <Tooltip formatter={(value) => `$${value.toLocaleString()}`} />
                    <Legend />
                    <Bar dataKey="revenue" fill="#2196F3" name="Ingresos" />
                    <Bar dataKey="profit" fill="#4CAF50" name="Ganancia" />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg font-semibold text-slate-800 dark:text-slate-200">
                Productos Más Vendidos
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={topProductsData} layout="horizontal">
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis type="number" tickFormatter={(value) => `$${value / 1000}k`} />
                  <YAxis dataKey="name" type="category" width={120} />
                  <Tooltip formatter={(value) => [`$${value.toLocaleString()}`, "Ingresos"]} />
                  <Bar dataKey="revenue" fill="#4CAF50" />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Reporte de Inventario */}
        <TabsContent value="inventory" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-slate-800 dark:text-slate-200">
                  Valor del Inventario
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={inventoryData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="month" />
                    <YAxis tickFormatter={(value) => `$${value / 1000000}M`} />
                    <Tooltip formatter={(value) => [`$${value.toLocaleString()}`, "Valor"]} />
                    <Line type="monotone" dataKey="stockValue" stroke="#607D8B" strokeWidth={3} />
                  </LineChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-slate-800 dark:text-slate-200">
                  Distribución por Categoría
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <PieChart>
                    <Pie
                      data={categoryData}
                      cx="50%"
                      cy="50%"
                      labelLine={false}
                      label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                      outerRadius={80}
                      fill="#8884d8"
                      dataKey="value"
                    >
                      {categoryData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg font-semibold text-slate-800 dark:text-slate-200">
                Productos con Bajo Stock
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {lowStockProducts.map((product, index) => (
                  <div key={index} className="flex items-center justify-between p-3 border rounded-lg">
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-3 h-3 rounded-full ${
                          product.status === "critical" ? "bg-red-500" : "bg-yellow-500"
                        }`}
                      />
                      <span className="font-medium text-slate-800 dark:text-slate-200">{product.name}</span>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <div className="text-sm text-slate-600 dark:text-slate-400">Stock actual</div>
                        <div className="font-semibold">{product.current} unidades</div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm text-slate-600 dark:text-slate-400">Mínimo</div>
                        <div className="font-semibold">{product.minimum} unidades</div>
                      </div>
                      <Badge variant={product.status === "critical" ? "destructive" : "secondary"}>
                        {product.status === "critical" ? "Crítico" : "Advertencia"}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Reporte de Productos */}
        <TabsContent value="products" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-slate-800 dark:text-slate-200">
                  Rotación de Productos
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={topProductsData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="name" angle={-45} textAnchor="end" height={80} />
                    <YAxis />
                    <Tooltip />
                    <Bar dataKey="sales" fill="#2196F3" name="Unidades Vendidas" />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-slate-800 dark:text-slate-200">
                  Evolución del Stock
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={inventoryData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="month" />
                    <YAxis />
                    <Tooltip />
                    <Legend />
                    <Line type="monotone" dataKey="products" stroke="#4CAF50" name="Total Productos" />
                    <Line type="monotone" dataKey="lowStock" stroke="#F44336" name="Bajo Stock" />
                  </LineChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Análisis Avanzado */}
        <TabsContent value="analysis" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-slate-800 dark:text-slate-200">
                  Análisis de Rentabilidad
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <AreaChart data={filteredSalesData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="month" />
                    <YAxis tickFormatter={(value) => `${value}%`} />
                    <Tooltip
                      formatter={(value, name, props) => [
                        `${((Number(value) / (props.payload?.revenue || 1)) * 100).toFixed(1)}%`,
                        "Margen de Ganancia",
                      ]}
                    />
                    <Area type="monotone" dataKey="profit" stroke="#FF9800" fill="#FF9800" fillOpacity={0.3} />
                  </AreaChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-slate-800 dark:text-slate-200">
                  Tendencia de Órdenes
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={filteredSalesData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="month" />
                    <YAxis />
                    <Tooltip />
                    <Line type="monotone" dataKey="orders" stroke="#9C27B0" strokeWidth={3} name="Órdenes" />
                  </LineChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          {/* Resumen ejecutivo */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg font-semibold text-slate-800 dark:text-slate-200">
                Resumen Ejecutivo
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="text-center p-4 bg-green-50 dark:bg-green-900/20 rounded-lg">
                  <div className="text-2xl font-bold text-green-600 mb-2">
                    {(
                      ((filteredSalesData[filteredSalesData.length - 1]?.revenue - filteredSalesData[0]?.revenue) /
                        filteredSalesData[0]?.revenue) *
                      100
                    ).toFixed(1)}
                    %
                  </div>
                  <div className="text-sm text-slate-600 dark:text-slate-400">Crecimiento en Ventas</div>
                </div>
                <div className="text-center p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
                  <div className="text-2xl font-bold text-blue-600 mb-2">
                    {inventoryData[inventoryData.length - 1]?.products || 0}
                  </div>
                  <div className="text-sm text-slate-600 dark:text-slate-400">Productos Activos</div>
                </div>
                <div className="text-center p-4 bg-slate-50 dark:bg-slate-800 rounded-lg">
                  <div className="text-2xl font-bold text-slate-600 dark:text-slate-400 mb-2">
                    {(filteredSalesData.reduce((sum, item) => sum + item.orders, 0) / filteredSalesData.length).toFixed(
                      0,
                    )}
                  </div>
                  <div className="text-sm text-slate-600 dark:text-slate-400">Órdenes Promedio/Mes</div>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
