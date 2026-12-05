import { useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  DollarSign,
  CreditCard,
  Smartphone,
  TrendingUp,
  TrendingDown,
  Calculator,
  Eye,
  Download,
  Plus,
  Minus,
  Lock,
  Unlock,
} from "lucide-react"

const cashMovements = [
  {
    id: 1,
    type: "sale",
    description: "Venta FC-B-0001-00000123",
    amount: 25000,
    paymentMethod: "Efectivo",
    time: "14:30",
    user: "Cajero 1",
  },
  {
    id: 2,
    type: "sale",
    description: "Venta FC-B-0001-00000124",
    amount: 15000,
    paymentMethod: "Tarjeta Débito",
    time: "14:15",
    user: "Cajero 1",
  },
  {
    id: 3,
    type: "expense",
    description: "Compra insumos oficina",
    amount: -3500,
    paymentMethod: "Efectivo",
    time: "13:45",
    user: "Admin",
  },
  {
    id: 4,
    type: "sale",
    description: "Venta FC-A-0001-00000125",
    amount: 45000,
    paymentMethod: "Transferencia",
    time: "13:20",
    user: "Cajero 1",
  },
  {
    id: 5,
    type: "withdrawal",
    description: "Retiro para banco",
    amount: -20000,
    paymentMethod: "Efectivo",
    time: "12:00",
    user: "Admin",
  },
]

const paymentMethods = {
  cash: { name: "Efectivo", icon: DollarSign, amount: 85000, transactions: 15 },
  debitCard: { name: "Tarjeta Débito", icon: CreditCard, amount: 125000, transactions: 22 },
  creditCard: { name: "Tarjeta Crédito", icon: CreditCard, amount: 95000, transactions: 18 },
  transfer: { name: "Transferencia", icon: Smartphone, amount: 75000, transactions: 12 },
  mercadoPago: { name: "Mercado Pago", icon: Smartphone, amount: 45000, transactions: 8 },
}

export function CashRegisterScreen() {
  const [isRegisterOpen, setIsRegisterOpen] = useState(true)
  const [openingAmount, setOpeningAmount] = useState(50000)
  const [newMovementAmount, setNewMovementAmount] = useState("")
  const [newMovementDescription, setNewMovementDescription] = useState("")
  const [selectedTab, setSelectedTab] = useState("overview")

  const totalSales = Object.values(paymentMethods).reduce((sum, method) => sum + method.amount, 0)
  const totalTransactions = Object.values(paymentMethods).reduce((sum, method) => sum + method.transactions, 0)
  const cashInRegister = paymentMethods.cash.amount + openingAmount
  const expenses = cashMovements.filter((m) => m.amount < 0).reduce((sum, m) => sum + Math.abs(m.amount), 0)

  const handleOpenRegister = () => {
    setIsRegisterOpen(true)
    console.log("Abriendo caja con:", openingAmount)
  }

  const handleCloseRegister = () => {
    setIsRegisterOpen(false)
    console.log("Cerrando caja")
  }

  const handleAddMovement = (type: "income" | "expense") => {
    const amount = Number.parseFloat(newMovementAmount)
    if (!amount || !newMovementDescription) return

    const movement = {
      id: Date.now(),
      type: type === "income" ? "income" : "expense",
      description: newMovementDescription,
      amount: type === "income" ? amount : -amount,
      paymentMethod: "Efectivo",
      time: new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }),
      user: "Admin",
    }

    console.log("Agregando movimiento:", movement)
    setNewMovementAmount("")
    setNewMovementDescription("")
  }

  const getMovementIcon = (type: string) => {
    switch (type) {
      case "sale":
        return <TrendingUp className="w-4 h-4 text-green-500" />
      case "expense":
      case "withdrawal":
        return <TrendingDown className="w-4 h-4 text-red-500" />
      default:
        return <DollarSign className="w-4 h-4 text-blue-500" />
    }
  }

  return (
    <div className="p-6 space-y-6 overflow-auto h-full">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-slate-800">Control de Caja</h1>
          <p className="text-slate-600">
            {new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" })}
          </p>
        </div>
        <div className="flex gap-3">
          <Badge className={isRegisterOpen ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}>
            {isRegisterOpen ? (
              <>
                <Unlock className="w-3 h-3 mr-1" />
                Caja Abierta
              </>
            ) : (
              <>
                <Lock className="w-3 h-3 mr-1" />
                Caja Cerrada
              </>
            )}
          </Badge>
          {isRegisterOpen ? (
            <Button onClick={handleCloseRegister} variant="outline" className="bg-red-50 border-red-200 text-red-700">
              <Lock className="w-4 h-4 mr-2" />
              Cerrar Caja
            </Button>
          ) : (
            <Button onClick={handleOpenRegister} className="bg-green-500 hover:bg-green-600">
              <Unlock className="w-4 h-4 mr-2" />
              Abrir Caja
            </Button>
          )}
        </div>
      </div>

      {/* Resumen principal */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <Card className="border-l-4 border-l-green-500">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-600">Ventas del Día</CardTitle>
            <TrendingUp className="h-4 w-4 text-green-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">${totalSales.toLocaleString("es-AR")}</div>
            <p className="text-xs text-slate-600">{totalTransactions} transacciones</p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-blue-500">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-600">Efectivo en Caja</CardTitle>
            <DollarSign className="h-4 w-4 text-blue-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-600">${cashInRegister.toLocaleString("es-AR")}</div>
            <p className="text-xs text-slate-600">Apertura: ${openingAmount.toLocaleString("es-AR")}</p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-purple-500">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-600">Tarjetas</CardTitle>
            <CreditCard className="h-4 w-4 text-purple-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-purple-600">
              ${(paymentMethods.debitCard.amount + paymentMethods.creditCard.amount).toLocaleString("es-AR")}
            </div>
            <p className="text-xs text-slate-600">
              {paymentMethods.debitCard.transactions + paymentMethods.creditCard.transactions} transacciones
            </p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-red-500">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-600">Gastos</CardTitle>
            <TrendingDown className="h-4 w-4 text-red-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-600">${expenses.toLocaleString("es-AR")}</div>
            <p className="text-xs text-slate-600">Egresos del día</p>
          </CardContent>
        </Card>
      </div>

      <Tabs value={selectedTab} onValueChange={setSelectedTab} className="space-y-6">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="overview">Resumen</TabsTrigger>
          <TabsTrigger value="movements">Movimientos</TabsTrigger>
          <TabsTrigger value="methods">Métodos de Pago</TabsTrigger>
          <TabsTrigger value="operations">Operaciones</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-slate-800">Estado de Caja</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-3">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Apertura:</span>
                    <span className="font-mono">${openingAmount.toLocaleString("es-AR")}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Ventas en Efectivo:</span>
                    <span className="font-mono text-green-600">
                      +${paymentMethods.cash.amount.toLocaleString("es-AR")}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Gastos:</span>
                    <span className="font-mono text-red-600">-${expenses.toLocaleString("es-AR")}</span>
                  </div>
                  <div className="border-t pt-2 flex justify-between font-semibold">
                    <span>Total en Caja:</span>
                    <span className="font-mono text-blue-600">${cashInRegister.toLocaleString("es-AR")}</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-slate-800">Resumen de Ventas</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="text-center p-3 bg-green-50 rounded-lg">
                    <div className="text-2xl font-bold text-green-600">${totalSales.toLocaleString("es-AR")}</div>
                    <div className="text-sm text-slate-600">Total Ventas</div>
                  </div>
                  <div className="text-center p-3 bg-blue-50 rounded-lg">
                    <div className="text-2xl font-bold text-blue-600">{totalTransactions}</div>
                    <div className="text-sm text-slate-600">Transacciones</div>
                  </div>
                </div>
                <div className="text-center p-3 bg-slate-50 rounded-lg">
                  <div className="text-xl font-bold text-slate-600">
                    ${(totalSales / totalTransactions).toLocaleString("es-AR")}
                  </div>
                  <div className="text-sm text-slate-600">Ticket Promedio</div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="movements" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg font-semibold text-slate-800">Movimientos del Día</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Hora</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead>Descripción</TableHead>
                    <TableHead>Método</TableHead>
                    <TableHead>Monto</TableHead>
                    <TableHead>Usuario</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {cashMovements.map((movement) => (
                    <TableRow key={movement.id}>
                      <TableCell className="font-mono text-sm">{movement.time}</TableCell>
                      <TableCell>{getMovementIcon(movement.type)}</TableCell>
                      <TableCell className="font-medium">{movement.description}</TableCell>
                      <TableCell>
                        <Badge variant="outline">{movement.paymentMethod}</Badge>
                      </TableCell>
                      <TableCell
                        className={`font-mono font-semibold ${movement.amount > 0 ? "text-green-600" : "text-red-600"}`}
                      >
                        {movement.amount > 0 ? "+" : ""}${Math.abs(movement.amount).toLocaleString("es-AR")}
                      </TableCell>
                      <TableCell className="text-sm">{movement.user}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="methods" className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Object.entries(paymentMethods).map(([key, method]) => {
              const Icon = method.icon
              return (
                <Card key={key}>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium text-slate-600">{method.name}</CardTitle>
                    <Icon className="h-4 w-4 text-slate-500" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-slate-800">${method.amount.toLocaleString("es-AR")}</div>
                    <p className="text-xs text-slate-600">{method.transactions} transacciones</p>
                    <div className="mt-2">
                      <div className="text-xs text-slate-600">Promedio por transacción:</div>
                      <div className="font-mono text-sm">
                        ${(method.amount / method.transactions).toLocaleString("es-AR")}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </TabsContent>

        <TabsContent value="operations" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-slate-800 flex items-center gap-2">
                  <Plus className="w-5 h-5" />
                  Agregar Ingreso
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label htmlFor="incomeAmount">Monto</Label>
                  <Input
                    id="incomeAmount"
                    type="number"
                    value={newMovementAmount}
                    onChange={(e) => setNewMovementAmount(e.target.value)}
                    placeholder="0.00"
                    className="font-mono"
                  />
                </div>
                <div>
                  <Label htmlFor="incomeDescription">Descripción</Label>
                  <Input
                    id="incomeDescription"
                    value={newMovementDescription}
                    onChange={(e) => setNewMovementDescription(e.target.value)}
                    placeholder="Descripción del ingreso..."
                  />
                </div>
                <Button
                  onClick={() => handleAddMovement("income")}
                  className="w-full bg-green-500 hover:bg-green-600"
                  disabled={!isRegisterOpen}
                >
                  <Plus className="w-4 h-4 mr-2" />
                  Agregar Ingreso
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-slate-800 flex items-center gap-2">
                  <Minus className="w-5 h-5" />
                  Agregar Gasto
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label htmlFor="expenseAmount">Monto</Label>
                  <Input
                    id="expenseAmount"
                    type="number"
                    value={newMovementAmount}
                    onChange={(e) => setNewMovementAmount(e.target.value)}
                    placeholder="0.00"
                    className="font-mono"
                  />
                </div>
                <div>
                  <Label htmlFor="expenseDescription">Descripción</Label>
                  <Input
                    id="expenseDescription"
                    value={newMovementDescription}
                    onChange={(e) => setNewMovementDescription(e.target.value)}
                    placeholder="Descripción del gasto..."
                  />
                </div>
                <Button
                  onClick={() => handleAddMovement("expense")}
                  className="w-full bg-red-500 hover:bg-red-600"
                  disabled={!isRegisterOpen}
                >
                  <Minus className="w-4 h-4 mr-2" />
                  Agregar Gasto
                </Button>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-slate-800 flex items-center gap-2">
                  <Calculator className="w-5 h-5" />
                  Operaciones de Caja
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <Button
                    variant="outline"
                    className="h-16 flex flex-col gap-2 bg-transparent"
                    disabled={!isRegisterOpen}
                  >
                    <Eye className="w-5 h-5" />
                    <span>Arqueo de Caja</span>
                  </Button>
                  <Button
                    variant="outline"
                    className="h-16 flex flex-col gap-2 bg-transparent"
                    disabled={!isRegisterOpen}
                  >
                    <Download className="w-5 h-5" />
                    <span>Reporte Diario</span>
                  </Button>
                  <Button
                    variant="outline"
                    className="h-16 flex flex-col gap-2 bg-transparent"
                    disabled={!isRegisterOpen}
                  >
                    <Calculator className="w-5 h-5" />
                    <span>Cuadre de Caja</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          {!isRegisterOpen && (
            <Card className="border-yellow-200 bg-yellow-50">
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <Lock className="w-5 h-5 text-yellow-600" />
                  <div>
                    <p className="font-medium text-yellow-800">Caja Cerrada</p>
                    <p className="text-sm text-yellow-700">
                      Para realizar operaciones de caja, primero debe abrir la caja con el monto inicial.
                    </p>
                  </div>
                  <div className="ml-auto">
                    <Input
                      type="number"
                      value={openingAmount}
                      onChange={(e) => setOpeningAmount(Number.parseFloat(e.target.value) || 0)}
                      placeholder="Monto inicial"
                      className="w-32 font-mono"
                    />
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  )
}
