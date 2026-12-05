import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { AlertTriangle, DollarSign, Activity, Package } from "lucide-react"
import { Badge } from "@/components/ui/badge"

const lowStockProducts = [
  { name: "Laptop Dell XPS 13", sku: "LAP001", stock: 2, minStock: 5 },
  { name: "Mouse Logitech MX", sku: "MOU003", stock: 1, minStock: 10 },
  { name: "Teclado Mecánico", sku: "TEC007", stock: 3, minStock: 8 },
]

const topProducts = [
  { name: "Laptop HP", sales: 45 },
  { name: 'Monitor 24"', sales: 32 },
  { name: "Impresora Canon", sales: 28 },
  { name: "Tablet Samsung", sales: 21 },
]

const recentMovements = [
  { type: "Entrada", product: "Laptop Dell XPS 13", quantity: 10, date: "2024-01-15" },
  { type: "Salida", product: "Mouse Logitech", quantity: 5, date: "2024-01-15" },
  { type: "Entrada", product: "Teclado Mecánico", quantity: 15, date: "2024-01-14" },
]

export function Dashboard() {
  return (
    <div className="px-4 py-6 md:px-8 md:py-7 space-y-6 overflow-auto h-full">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight tabular tracking-tight text-foreground">Dashboard</h1>
        <div className="text-sm text-muted-foreground">Última actualización: {new Date().toLocaleString()}</div>
      </div>

      {/* Widgets principales */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <Card className="">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Productos bajo stock</CardTitle>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-destructive-soft text-destructive">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight tabular text-destructive">{lowStockProducts.length}</div>
            <p className="text-xs text-muted-foreground">Requieren atención</p>
          </CardContent>
        </Card>

        <Card className="">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Valor total inventario</CardTitle>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-success-soft text-success">
              <DollarSign className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight tabular text-success">$2,847,350</div>
            <p className="text-xs text-muted-foreground">+12% vs mes anterior</p>
          </CardContent>
        </Card>

        <Card className="">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Productos activos</CardTitle>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-info-soft text-info">
              <Package className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight tabular text-foreground">1,247</div>
            <p className="text-xs text-muted-foreground">En inventario</p>
          </CardContent>
        </Card>

        <Card className="">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Movimientos hoy</CardTitle>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <Activity className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight tabular text-muted-foreground">23</div>
            <p className="text-xs text-muted-foreground">Entradas y salidas</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Productos con Bajo Stock */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base font-semibold text-foreground">Productos con bajo stock</CardTitle>
            <Button size="sm" className="bg-info hover:bg-info">
              Crear orden de compra
            </Button>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {lowStockProducts.map((product, index) => (
                <div
                  key={index}
                  className="flex items-center justify-between p-3 bg-destructive-soft rounded-lg border border-destructive/30"
                >
                  <div>
                    <p className="font-medium text-foreground">{product.name}</p>
                    <p className="text-sm text-muted-foreground">SKU: {product.sku}</p>
                  </div>
                  <div className="text-right">
                    <Badge variant="destructive" className="mb-1">
                      {product.stock} unidades
                    </Badge>
                    <p className="text-xs text-muted-foreground">Mín: {product.minStock}</p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Productos Más Vendidos */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold text-foreground">Productos más vendidos</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {topProducts.map((product, index) => (
                <div key={index} className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 bg-success-soft rounded-full flex items-center justify-center">
                      <span className="text-sm font-semibold text-success">{index + 1}</span>
                    </div>
                    <span className="font-medium text-foreground">{product.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-20 h-2 bg-muted rounded-full overflow-hidden">
                      <div
                        className="h-full bg-primary rounded-full"
                        style={{ width: `${(product.sales / 50) * 100}%` }}
                      />
                    </div>
                    <span className="text-sm font-semibold text-muted-foreground">{product.sales}</span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Últimos Movimientos */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base font-semibold text-foreground">Últimos movimientos</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {recentMovements.map((movement, index) => (
              <div key={index} className="flex items-center justify-between p-3 border rounded-lg">
                <div className="flex items-center gap-3">
                  <Badge
                    variant={movement.type === "Entrada" ? "default" : "secondary"}
                    className={movement.type === "Entrada" ? "bg-primary" : "bg-destructive"}
                  >
                    {movement.type}
                  </Badge>
                  <span className="font-medium text-foreground">{movement.product}</span>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-foreground">{movement.quantity} unidades</p>
                  <p className="text-sm text-muted-foreground">{movement.date}</p>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
