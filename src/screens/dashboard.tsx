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
    <div className="p-6 space-y-6 overflow-auto h-full">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-slate-800">Dashboard</h1>
        <div className="text-sm text-slate-600">Última actualización: {new Date().toLocaleString()}</div>
      </div>

      {/* Widgets principales */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <Card className="border-l-4 border-l-red-500">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-600">Productos Bajo Stock</CardTitle>
            <AlertTriangle className="h-4 w-4 text-red-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-600">{lowStockProducts.length}</div>
            <p className="text-xs text-slate-600">Requieren atención</p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-green-500">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-600">Valor Total Inventario</CardTitle>
            <DollarSign className="h-4 w-4 text-green-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">$2,847,350</div>
            <p className="text-xs text-slate-600">+12% vs mes anterior</p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-blue-500">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-600">Productos Activos</CardTitle>
            <Package className="h-4 w-4 text-blue-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-600">1,247</div>
            <p className="text-xs text-slate-600">En inventario</p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-slate-500">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-600">Movimientos Hoy</CardTitle>
            <Activity className="h-4 w-4 text-slate-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-600">23</div>
            <p className="text-xs text-slate-600">Entradas y salidas</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Productos con Bajo Stock */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-lg font-semibold text-slate-800">Productos con Bajo Stock</CardTitle>
            <Button size="sm" className="bg-blue-500 hover:bg-blue-600">
              Crear Orden de Compra
            </Button>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {lowStockProducts.map((product, index) => (
                <div
                  key={index}
                  className="flex items-center justify-between p-3 bg-red-50 rounded-lg border border-red-200"
                >
                  <div>
                    <p className="font-medium text-slate-800">{product.name}</p>
                    <p className="text-sm text-slate-600">SKU: {product.sku}</p>
                  </div>
                  <div className="text-right">
                    <Badge variant="destructive" className="mb-1">
                      {product.stock} unidades
                    </Badge>
                    <p className="text-xs text-slate-600">Mín: {product.minStock}</p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Productos Más Vendidos */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg font-semibold text-slate-800">Productos Más Vendidos</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {topProducts.map((product, index) => (
                <div key={index} className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 bg-green-100 rounded-full flex items-center justify-center">
                      <span className="text-sm font-semibold text-green-600">{index + 1}</span>
                    </div>
                    <span className="font-medium text-slate-800">{product.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-20 h-2 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-green-500 rounded-full"
                        style={{ width: `${(product.sales / 50) * 100}%` }}
                      />
                    </div>
                    <span className="text-sm font-semibold text-slate-600">{product.sales}</span>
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
          <CardTitle className="text-lg font-semibold text-slate-800">Últimos Movimientos</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {recentMovements.map((movement, index) => (
              <div key={index} className="flex items-center justify-between p-3 border rounded-lg">
                <div className="flex items-center gap-3">
                  <Badge
                    variant={movement.type === "Entrada" ? "default" : "secondary"}
                    className={movement.type === "Entrada" ? "bg-green-500" : "bg-red-500"}
                  >
                    {movement.type}
                  </Badge>
                  <span className="font-medium text-slate-800">{movement.product}</span>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-slate-800">{movement.quantity} unidades</p>
                  <p className="text-sm text-slate-600">{movement.date}</p>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
