import { useState, useMemo } from "react"
import { useNavigate } from "@tanstack/react-router"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from "recharts"
import {
  TrendingUp,
  DollarSign,
  Package,
  Users,
  ShoppingCart,
  AlertTriangle,
  CreditCard,
  Truck,
  Globe,
  Calendar,
  Target,
  TrendingDown,
  Maximize2,
} from "lucide-react"

// Datos simulados para el dashboard argentino
const todayMetrics = {
  sales: {
    amount: 125000,
    transactions: 47,
    growth: 12.5,
    cash: 45000,
    card: 65000,
    transfer: 15000,
  },
  inventory: {
    totalValue: 2847350,
    lowStock: 8,
    outOfStock: 3,
    topSelling: "Laptop Dell XPS 13",
  },
  customers: {
    total: 1247,
    new: 5,
    returning: 42,
    vip: 23,
  },
  suppliers: {
    active: 15,
    pendingOrders: 6,
    overduePayments: 2,
  },
}

const salesDataByPeriod = {
  today: [
    { day: "Lun", sales: 85000, profit: 18700, products: ["Laptop Dell XPS 13", "Mouse Logitech"], growth: -5.2 },
    { day: "Mar", sales: 92000, profit: 20240, products: ["Monitor Samsung", "Teclado Corsair"], growth: 8.1 },
    { day: "Mié", sales: 78000, profit: 17160, products: ["Impresora Canon", "Mouse Logitech"], growth: -12.3 },
    { day: "Jue", sales: 105000, profit: 23100, products: ["Laptop Dell XPS 13", "Monitor Samsung"], growth: 15.7 },
    {
      day: "Vie",
      sales: 125000,
      profit: 27500,
      products: ["Laptop Dell XPS 13", "Teclado Corsair", "Mouse Logitech"],
      growth: 19.0,
    },
    { day: "Sáb", sales: 145000, profit: 31900, products: ["Monitor Samsung", "Impresora Canon"], growth: 22.5 },
    { day: "Dom", sales: 67000, profit: 14740, products: ["Mouse Logitech"], growth: -18.2 },
  ],
  week: [
    { day: "Sem 1", sales: 650000, profit: 143000, products: ["Laptops", "Monitores"], growth: 8.5 },
    { day: "Sem 2", sales: 720000, profit: 158400, products: ["Periféricos", "Impresoras"], growth: 10.8 },
    { day: "Sem 3", sales: 680000, profit: 149600, products: ["Laptops", "Accesorios"], growth: 4.6 },
    { day: "Sem 4", sales: 780000, profit: 171600, products: ["Monitores", "Teclados"], growth: 14.7 },
  ],
  month: [
    { day: "Ene", sales: 2400000, profit: 528000, products: ["Computadoras", "Periféricos"], growth: 12.3 },
    { day: "Feb", sales: 2600000, profit: 572000, products: ["Monitores", "Impresoras"], growth: 8.3 },
    { day: "Mar", sales: 2800000, profit: 616000, products: ["Laptops", "Accesorios"], growth: 7.7 },
    { day: "Abr", sales: 2750000, profit: 605000, products: ["Periféricos", "Software"], growth: -1.8 },
  ],
}

const paymentMethodsData = [
  { name: "Efectivo", value: 36, amount: 45000, color: "#14A08C" },
  { name: "Tarjeta", value: 52, amount: 65000, color: "#4C7CE0" },
  { name: "Transferencia", value: 12, amount: 15000, color: "#E59A2F" },
]

const topProducts = [
  { name: "Laptop Dell XPS 13", sold: 12, revenue: 504000, profit: 110880 },
  { name: 'Monitor Samsung 24"', sold: 18, revenue: 405000, profit: 89100 },
  { name: "Mouse Logitech MX", sold: 35, revenue: 140000, profit: 30800 },
  { name: "Teclado Corsair", sold: 8, revenue: 176000, profit: 38720 },
]

const alerts = [
  { type: "stock", message: "8 productos con stock bajo", priority: "high", icon: AlertTriangle },
  { type: "payment", message: "2 proveedores con pagos vencidos", priority: "medium", icon: CreditCard },
  { type: "order", message: "6 órdenes de compra pendientes", priority: "low", icon: Truck },
  { type: "ecommerce", message: "Sincronización e-commerce OK", priority: "info", icon: Globe },
]

export function EnhancedDashboard() {
  const navigate = useNavigate()
  const [selectedPeriod, setSelectedPeriod] = useState("today")
  const [isFullView, setIsFullView] = useState(false)

  const salesData = useMemo(() => {
    return salesDataByPeriod[selectedPeriod] || salesDataByPeriod.today
  }, [selectedPeriod])

  const profitMargin = ((todayMetrics.sales.amount * 0.22) / todayMetrics.sales.amount) * 100

  const handlePeriodChange = (period: string) => {
    setSelectedPeriod(period)
  }

  const handleFullView = () => {
    setIsFullView(!isFullView)
  }

  const handleNewSale = () => {
    navigate({ to: "/caja" })
  }

  const handleInventory = () => {
    navigate({ to: "/productos" })
  }

  return (
    <div className="px-4 py-6 md:px-8 md:py-7 space-y-6 overflow-auto h-full bg-background text-foreground">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight tabular tracking-tight text-foreground">Dashboard Comercial</h1>
          <p className="text-muted-foreground">
            Hoy, {new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" })}
          </p>
        </div>
        <div className="flex gap-3">
          <Select value={selectedPeriod} onValueChange={handlePeriodChange}>
            <SelectTrigger className="w-40">
              <Calendar className="w-4 h-4 mr-2" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="today">Hoy</SelectItem>
              <SelectItem value="week">Esta Semana</SelectItem>
              <SelectItem value="month">Este Mes</SelectItem>
              <SelectItem value="quarter">Este Trimestre</SelectItem>
              <SelectItem value="year">Este Año</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={handleFullView}>
            <Maximize2 className="w-4 h-4 mr-2" />
            {isFullView ? "Vista Normal" : "Vista Completa"}
          </Button>
        </div>
      </div>

      {/* Alertas Críticas */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {alerts.map((alert, index) => {
          const Icon = alert.icon
          const colorClass = {
            high: "border-destructive/25 bg-destructive-soft text-destructive",
            medium: "border-warning/25 bg-warning-soft text-warning",
            low: "border-info/25 bg-info-soft text-info",
            info: "border-success/25 bg-success-soft text-success",
          }[alert.priority]

          return (
            <Card key={index} className={`shadow-none ${colorClass}`}>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <Icon className="w-5 h-5 shrink-0" />
                  <p className="text-sm font-medium">{alert.message}</p>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* Métricas Principales */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <Card className="">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Ventas de Hoy</CardTitle>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-success-soft text-success">
              <DollarSign className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight tabular text-success">
              ${todayMetrics.sales.amount.toLocaleString("es-AR")}
            </div>
            <div className="flex items-center text-xs text-muted-foreground">
              <TrendingUp className="w-3 h-3 mr-1 text-success" />+{todayMetrics.sales.growth}% vs ayer
            </div>
            <div className="text-xs text-muted-foreground mt-1">{todayMetrics.sales.transactions} transacciones</div>
          </CardContent>
        </Card>

        <Card className="">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Margen de Ganancia</CardTitle>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-info-soft text-info">
              <Target className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight tabular text-foreground">{profitMargin.toFixed(1)}%</div>
            <div className="text-xs text-muted-foreground">
              Ganancia: ${(todayMetrics.sales.amount * 0.22).toLocaleString("es-AR")}
            </div>
            <Progress value={profitMargin} className="mt-2" />
          </CardContent>
        </Card>

        <Card className="">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Inventario</CardTitle>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <Package className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight tabular text-foreground">
              ${todayMetrics.inventory.totalValue.toLocaleString("es-AR")}
            </div>
            <div className="flex items-center text-xs text-muted-foreground">
              <AlertTriangle className="w-3 h-3 mr-1 text-destructive" />
              {todayMetrics.inventory.lowStock} productos bajo stock
            </div>
          </CardContent>
        </Card>

        <Card className="">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Clientes</CardTitle>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-soft text-violet">
              <Users className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight tabular text-foreground">
              {todayMetrics.customers.total}
            </div>
            <div className="text-xs text-muted-foreground">
              {todayMetrics.customers.new} nuevos hoy | {todayMetrics.customers.vip} VIP
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Ventas de la Semana */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base font-semibold text-foreground">
              Ventas -{" "}
              {selectedPeriod === "today" ? "Esta Semana" : selectedPeriod === "week" ? "Por Semanas" : "Por Meses"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={salesData}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                <XAxis dataKey="day" className="text-muted-foreground" />
                <YAxis tickFormatter={(value) => `$${value / 1000}k`} className="text-muted-foreground" />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (active && payload && payload.length) {
                      const data = payload[0].payload
                      return (
                        <div className="bg-background border rounded-lg p-3 shadow-lg">
                          <p className="font-semibold text-foreground">{label}</p>
                          <p className="text-success">
                            Ventas: ${payload[0].value?.toLocaleString("es-AR")}
                          </p>
                          <p className="text-info">
                            Ganancia: ${payload[1]?.value?.toLocaleString("es-AR")}
                          </p>
                          <div className="flex items-center gap-1 mt-1">
                            {data.growth > 0 ? (
                              <TrendingUp className="w-3 h-3 text-success" />
                            ) : (
                              <TrendingDown className="w-3 h-3 text-destructive" />
                            )}
                            <span
                              className={`text-xs ${data.growth > 0 ? "text-success" : "text-destructive"}`}
                            >
                              {data.growth > 0 ? "+" : ""}
                              {data.growth}% vs período anterior
                            </span>
                          </div>
                          <div className="mt-2">
                            <p className="text-xs text-muted-foreground">Productos vendidos:</p>
                            {data.products.map((product: string, index: number) => (
                              <p key={index} className="text-xs text-foreground">
                                • {product}
                              </p>
                            ))}
                          </div>
                        </div>
                      )
                    }
                    return null
                  }}
                />
                <Bar radius={[6, 6, 0, 0]} dataKey="sales" fill="#14A08C" name="sales" />
                <Bar radius={[6, 6, 0, 0]} dataKey="profit" fill="#4C7CE0" name="profit" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Métodos de Pago */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold text-foreground">Métodos de Pago Hoy</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie
                  data={paymentMethodsData}
                  cx="50%"
                  cy="50%"
                  outerRadius={60}
                  fill="#8B6CEF"
                  dataKey="value"
                  label={({ name, value }) => `${name} ${value}%`}
                >
                  {paymentMethodsData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
            <div className="space-y-2 mt-4">
              {paymentMethodsData.map((method, index) => (
                <div key={index} className="flex justify-between text-sm">
                  <span className="text-foreground">{method.name}:</span>
                  <span className="font-semibold text-foreground">${method.amount.toLocaleString("es-AR")}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Productos Más Vendidos */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold text-foreground">Top Productos Hoy</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {topProducts.map((product, index) => (
                <div
                  key={index}
                  className="flex items-center justify-between p-3 border rounded-lg hover:bg-muted/50 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 bg-success-soft rounded-full flex items-center justify-center">
                      <span className="text-sm font-semibold text-success">{index + 1}</span>
                    </div>
                    <div>
                      <p className="font-medium text-foreground">{product.name}</p>
                      <p className="text-sm text-muted-foreground">{product.sold} vendidos</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-success">
                      ${product.revenue.toLocaleString("es-AR")}
                    </p>
                    <p className="text-xs text-muted-foreground">Ganancia: ${product.profit.toLocaleString("es-AR")}</p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Estado del Negocio */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold text-foreground">Estado del Negocio</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="text-center p-3 bg-success-soft rounded-lg">
                <div className="text-2xl font-bold tracking-tight tabular text-success">
                  {todayMetrics.suppliers.active}
                </div>
                <div className="text-sm text-muted-foreground">Proveedores Activos</div>
              </div>
              <div className="text-center p-3 bg-info-soft rounded-lg">
                <div className="text-2xl font-bold tracking-tight tabular text-foreground">
                  {todayMetrics.suppliers.pendingOrders}
                </div>
                <div className="text-sm text-muted-foreground">Órdenes Pendientes</div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Caja del Día:</span>
                <span className="font-semibold text-success">
                  ${todayMetrics.sales.cash.toLocaleString("es-AR")}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Productos sin Stock:</span>
                <Badge variant="destructive">{todayMetrics.inventory.outOfStock}</Badge>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Más Vendido:</span>
                <span className="font-medium text-foreground">{todayMetrics.inventory.topSelling}</span>
              </div>
            </div>

            <div className="pt-4 border-t">
              <div className="flex gap-2">
                <Button size="sm" className="flex-1 bg-primary hover:bg-primary/90" onClick={handleNewSale}>
                  <ShoppingCart className="w-4 h-4 mr-2" />
                  Nueva Venta
                </Button>
                <Button size="sm" variant="outline" className="flex-1 bg-transparent" onClick={handleInventory}>
                  <Package className="w-4 h-4 mr-2" />
                  Inventario
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
