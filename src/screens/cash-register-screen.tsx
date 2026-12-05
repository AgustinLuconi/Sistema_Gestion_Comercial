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
        return <TrendingUp className="w-4 h-4 text-success" />
      case "expense":
      case "withdrawal":
        return <TrendingDown className="w-4 h-4 text-destructive" />
      default:
        return <DollarSign className="w-4 h-4 text-info" />
    }
  }

  return (
    <div className="px-4 py-6 md:px-8 md:py-7 space-y-6 overflow-auto h-full">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight tabular tracking-tight text-foreground">Control de Caja</h1>
          <p className="text-muted-foreground">
            {new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" })}
          </p>
        </div>
        <div className="flex gap-3">
          <Badge className={isRegisterOpen ? "bg-success-soft text-success" : "bg-destructive-soft text-destructive"}>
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
            <Button onClick={handleCloseRegister} variant="outline" className="bg-destructive-soft border-destructive/30 text-destructive">
              <Lock className="w-4 h-4 mr-2" />
              Cerrar Caja
            </Button>
          ) : (
            <Button onClick={handleOpenRegister} className="bg-primary hover:bg-primary/90">
              <Unlock className="w-4 h-4 mr-2" />
              Abrir Caja
            </Button>
          )}
        </div>
      </div>

      {/* Resumen principal */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <Card className="">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Ventas del Día</CardTitle>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-success-soft text-success">
              <TrendingUp className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight tabular text-success">${totalSales.toLocaleString("es-AR")}</div>
            <p className="text-xs text-muted-foreground">{totalTransactions} transacciones</p>
          </CardContent>
        </Card>

        <Card className="">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Efectivo en Caja</CardTitle>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-info-soft text-info">
              <DollarSign className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight tabular text-foreground">${cashInRegister.toLocaleString("es-AR")}</div>
            <p className="text-xs text-muted-foreground">Apertura: ${openingAmount.toLocaleString("es-AR")}</p>
          </CardContent>
        </Card>

        <Card className="">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Tarjetas</CardTitle>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-soft text-violet">
              <CreditCard className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight tabular text-foreground">
              ${(paymentMethods.debitCard.amount + paymentMethods.creditCard.amount).toLocaleString("es-AR")}
            </div>
            <p className="text-xs text-muted-foreground">
              {paymentMethods.debitCard.transactions + paymentMethods.creditCard.transactions} transacciones
            </p>
          </CardContent>
        </Card>

        <Card className="">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Gastos</CardTitle>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-destructive-soft text-destructive">
              <TrendingDown className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight tabular text-destructive">${expenses.toLocaleString("es-AR")}</div>
            <p className="text-xs text-muted-foreground">Egresos del día</p>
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
                <CardTitle className="text-base font-semibold text-foreground">Estado de Caja</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-3">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Apertura:</span>
                    <span className="tabular">${openingAmount.toLocaleString("es-AR")}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Ventas en Efectivo:</span>
                    <span className="tabular text-success">
                      +${paymentMethods.cash.amount.toLocaleString("es-AR")}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Gastos:</span>
                    <span className="tabular text-destructive">-${expenses.toLocaleString("es-AR")}</span>
                  </div>
                  <div className="border-t pt-2 flex justify-between font-semibold">
                    <span>Total en Caja:</span>
                    <span className="tabular text-info">${cashInRegister.toLocaleString("es-AR")}</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base font-semibold text-foreground">Resumen de Ventas</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="text-center p-3 bg-success-soft rounded-lg">
                    <div className="text-2xl font-bold tracking-tight tabular text-success">${totalSales.toLocaleString("es-AR")}</div>
                    <div className="text-sm text-muted-foreground">Total Ventas</div>
                  </div>
                  <div className="text-center p-3 bg-info-soft rounded-lg">
                    <div className="text-2xl font-bold tracking-tight tabular text-foreground">{totalTransactions}</div>
                    <div className="text-sm text-muted-foreground">Transacciones</div>
                  </div>
                </div>
                <div className="text-center p-3 bg-muted rounded-lg">
                  <div className="text-xl font-bold text-muted-foreground">
                    ${(totalSales / totalTransactions).toLocaleString("es-AR")}
                  </div>
                  <div className="text-sm text-muted-foreground">Ticket Promedio</div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="movements" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-semibold text-foreground">Movimientos del Día</CardTitle>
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
                      <TableCell className="tabular text-sm">{movement.time}</TableCell>
                      <TableCell>{getMovementIcon(movement.type)}</TableCell>
                      <TableCell className="font-medium">{movement.description}</TableCell>
                      <TableCell>
                        <Badge variant="outline">{movement.paymentMethod}</Badge>
                      </TableCell>
                      <TableCell
                        className={`tabular font-semibold ${movement.amount > 0 ? "text-success" : "text-destructive"}`}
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
                    <CardTitle className="text-sm font-medium text-muted-foreground">{method.name}</CardTitle>
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                      <Icon className="h-4 w-4" />
                    </span>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold tracking-tight tabular text-foreground">${method.amount.toLocaleString("es-AR")}</div>
                    <p className="text-xs text-muted-foreground">{method.transactions} transacciones</p>
                    <div className="mt-2">
                      <div className="text-xs text-muted-foreground">Promedio por transacción:</div>
                      <div className="tabular text-sm">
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
                <CardTitle className="text-base font-semibold text-foreground flex items-center gap-2">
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
                    className="tabular"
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
                  className="w-full bg-primary hover:bg-primary/90"
                  disabled={!isRegisterOpen}
                >
                  <Plus className="w-4 h-4 mr-2" />
                  Agregar Ingreso
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base font-semibold text-foreground flex items-center gap-2">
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
                    className="tabular"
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
                  className="w-full bg-destructive hover:bg-destructive"
                  disabled={!isRegisterOpen}
                >
                  <Minus className="w-4 h-4 mr-2" />
                  Agregar Gasto
                </Button>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base font-semibold text-foreground flex items-center gap-2">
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
            <Card className="border-warning/30 bg-warning-soft">
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <Lock className="w-5 h-5 text-warning" />
                  <div>
                    <p className="font-medium text-warning">Caja Cerrada</p>
                    <p className="text-sm text-warning">
                      Para realizar operaciones de caja, primero debe abrir la caja con el monto inicial.
                    </p>
                  </div>
                  <div className="ml-auto">
                    <Input
                      type="number"
                      value={openingAmount}
                      onChange={(e) => setOpeningAmount(Number.parseFloat(e.target.value) || 0)}
                      placeholder="Monto inicial"
                      className="w-32 tabular"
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
