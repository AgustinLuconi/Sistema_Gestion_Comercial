import { useState, useMemo } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Plus,
  Search,
  Filter,
  MoreHorizontal,
  Edit,
  Eye,
  Star,
  Phone,
  Mail,
  MapPin,
  CreditCard,
  TrendingUp,
  Users,
  DollarSign,
  Download,
  RefreshCw,
  X,
  FileText,
  History,
} from "lucide-react"
import { CustomerModal } from "./customer-modal"

const customers = [
  {
    id: 1,
    name: "Juan Carlos Pérez",
    email: "juan.perez@email.com",
    phone: "+54 11 4567-8901",
    address: "Av. Corrientes 1234, CABA",
    city: "CABA",
    cuit: "20-12345678-9",
    customerType: "B",
    category: "VIP",
    totalPurchases: 450000,
    lastPurchase: "2024-01-15",
    averageTicket: 15000,
    totalOrders: 30,
    status: "active",
    registrationDate: "2023-03-15",
    creditLimit: 100000,
    currentBalance: 25000,
  },
  {
    id: 2,
    name: "María González",
    email: "maria.gonzalez@empresa.com",
    phone: "+54 11 9876-5432",
    address: "San Martín 567, Vicente López",
    city: "Vicente López",
    cuit: "27-87654321-0",
    customerType: "A",
    category: "Premium",
    totalPurchases: 780000,
    lastPurchase: "2024-01-14",
    averageTicket: 26000,
    totalOrders: 30,
    status: "active",
    registrationDate: "2023-01-10",
    creditLimit: 200000,
    currentBalance: 0,
  },
  {
    id: 3,
    name: "Roberto Silva",
    email: "roberto.silva@gmail.com",
    phone: "+54 11 2345-6789",
    address: "Belgrano 890, San Isidro",
    city: "San Isidro",
    cuit: "23-45678901-2",
    customerType: "B",
    category: "Regular",
    totalPurchases: 125000,
    lastPurchase: "2024-01-10",
    averageTicket: 8300,
    totalOrders: 15,
    status: "active",
    registrationDate: "2023-08-22",
    creditLimit: 50000,
    currentBalance: 15000,
  },
  {
    id: 4,
    name: "Ana Martínez",
    email: "ana.martinez@hotmail.com",
    phone: "+54 11 8765-4321",
    address: "Rivadavia 2345, Morón",
    city: "Morón",
    cuit: "27-56789012-3",
    customerType: "C",
    category: "Nuevo",
    totalPurchases: 35000,
    lastPurchase: "2024-01-08",
    averageTicket: 7000,
    totalOrders: 5,
    status: "active",
    registrationDate: "2024-01-01",
    creditLimit: 20000,
    currentBalance: 5000,
  },
  {
    id: 5,
    name: "Carlos Rodríguez",
    email: "carlos.rodriguez@outlook.com",
    phone: "+54 11 3456-7890",
    address: "Alsina 1567, La Plata",
    city: "La Plata",
    cuit: "20-34567890-1",
    customerType: "B",
    category: "Regular",
    totalPurchases: 89000,
    lastPurchase: "2023-12-28",
    averageTicket: 11000,
    totalOrders: 8,
    status: "inactive",
    registrationDate: "2023-06-10",
    creditLimit: 40000,
    currentBalance: 12000,
  },
]

const recentSales = [
  {
    id: 1,
    customer: "Juan Carlos Pérez",
    customerId: 1,
    amount: 25000,
    date: "2024-01-15",
    invoice: "FC-B-0001-00000123",
    paymentMethod: "Tarjeta",
    status: "paid",
    products: ["Laptop Dell XPS", "Mouse Logitech"],
  },
  {
    id: 2,
    customer: "María González",
    customerId: 2,
    amount: 45000,
    date: "2024-01-14",
    invoice: "FC-A-0001-00000124",
    paymentMethod: "Transferencia",
    status: "paid",
    products: ["Monitor Samsung", "Teclado Corsair"],
  },
  {
    id: 3,
    customer: "Roberto Silva",
    customerId: 3,
    amount: 12000,
    date: "2024-01-10",
    invoice: "FC-B-0001-00000125",
    paymentMethod: "Efectivo",
    status: "paid",
    products: ["Impresora Canon"],
  },
  {
    id: 4,
    customer: "Ana Martínez",
    customerId: 4,
    amount: 8500,
    date: "2024-01-08",
    invoice: "FC-C-0001-00000126",
    paymentMethod: "Cuenta Corriente",
    status: "pending",
    products: ["Cables HDMI", "Adaptador USB"],
  },
]

export function CustomersScreen() {
  const [searchTerm, setSearchTerm] = useState("")
  const [selectedCustomer, setSelectedCustomer] = useState(null)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [activeTab, setActiveTab] = useState("customers")
  const [filters, setFilters] = useState({
    category: "all",
    customerType: "all",
    status: "all",
    city: "all",
  })
  const [sortBy, setSortBy] = useState("name")
  const [sortOrder, setSortOrder] = useState("asc")
  const [dateRange, setDateRange] = useState({ from: null, to: null })

  // Filtered and sorted customers
  const filteredCustomers = useMemo(() => {
    const filtered = customers.filter((customer) => {
      const matchesSearch =
        customer.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        customer.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
        customer.cuit.includes(searchTerm) ||
        customer.city.toLowerCase().includes(searchTerm.toLowerCase())

      const matchesCategory = filters.category === "all" || customer.category === filters.category
      const matchesType = filters.customerType === "all" || customer.customerType === filters.customerType
      const matchesStatus = filters.status === "all" || customer.status === filters.status
      const matchesCity = filters.city === "all" || customer.city === filters.city

      return matchesSearch && matchesCategory && matchesType && matchesStatus && matchesCity
    })

    // Sort customers
    filtered.sort((a, b) => {
      let aValue = a[sortBy]
      let bValue = b[sortBy]

      if (sortBy === "totalPurchases" || sortBy === "averageTicket" || sortBy === "totalOrders") {
        aValue = Number(aValue)
        bValue = Number(bValue)
      }

      if (sortOrder === "asc") {
        return aValue < bValue ? -1 : aValue > bValue ? 1 : 0
      } else {
        return aValue > bValue ? -1 : aValue < bValue ? 1 : 0
      }
    })

    return filtered
  }, [customers, searchTerm, filters, sortBy, sortOrder])

  const handleCreateCustomer = () => {
    setSelectedCustomer(null)
    setIsModalOpen(true)
  }

  const handleEditCustomer = (customer) => {
    setSelectedCustomer(customer)
    setIsModalOpen(true)
  }

  const handleClearFilters = () => {
    setFilters({
      category: "all",
      customerType: "all",
      status: "all",
      city: "all",
    })
    setSearchTerm("")
  }

  const handleExportCustomers = () => {
    const csvContent = [
      ["Nombre", "Email", "Teléfono", "CUIT", "Tipo", "Categoría", "Total Compras", "Última Compra"].join(","),
      ...filteredCustomers.map((customer) =>
        [
          customer.name,
          customer.email,
          customer.phone,
          customer.cuit,
          customer.customerType,
          customer.category,
          customer.totalPurchases,
          customer.lastPurchase,
        ].join(","),
      ),
    ].join("\n")

    const blob = new Blob([csvContent], { type: "text/csv" })
    const url = window.URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = "clientes.csv"
    a.click()
    window.URL.revokeObjectURL(url)
  }

  const getCategoryBadge = (category: string) => {
    const config = {
      VIP: "bg-purple-100 text-purple-800 hover:bg-purple-100",
      Premium: "bg-blue-100 text-blue-800 hover:bg-blue-100",
      Regular: "bg-green-100 text-green-800 hover:bg-green-100",
      Nuevo: "bg-yellow-100 text-yellow-800 hover:bg-yellow-100",
    }
    return <Badge className={config[category] || "bg-gray-100 text-gray-800"}>{category}</Badge>
  }

  const getCustomerTypeBadge = (type: string) => {
    const config = {
      A: "bg-red-100 text-red-800 hover:bg-red-100",
      B: "bg-blue-100 text-blue-800 hover:bg-blue-100",
      C: "bg-green-100 text-green-800 hover:bg-green-100",
    }
    return <Badge className={config[type] || "bg-gray-100 text-gray-800"}>Tipo {type}</Badge>
  }

  const getStatusBadge = (status: string) => {
    const config = {
      active: "bg-green-100 text-green-800 hover:bg-green-100",
      inactive: "bg-red-100 text-red-800 hover:bg-red-100",
    }
    return (
      <Badge className={config[status] || "bg-gray-100 text-gray-800"}>
        {status === "active" ? "Activo" : "Inactivo"}
      </Badge>
    )
  }

  const getPaymentStatusBadge = (status: string) => {
    const config = {
      paid: "bg-green-100 text-green-800 hover:bg-green-100",
      pending: "bg-yellow-100 text-yellow-800 hover:bg-yellow-100",
      overdue: "bg-red-100 text-red-800 hover:bg-red-100",
    }
    const labels = {
      paid: "Pagado",
      pending: "Pendiente",
      overdue: "Vencido",
    }
    return <Badge className={config[status] || "bg-gray-100 text-gray-800"}>{labels[status] || status}</Badge>
  }

  // Get unique cities for filter
  const cities = [...new Set(customers.map((c) => c.city))]

  // Métricas
  const metrics = {
    total: filteredCustomers.length,
    active: filteredCustomers.filter((c) => c.status === "active").length,
    vip: filteredCustomers.filter((c) => c.category === "VIP").length,
    totalRevenue: filteredCustomers.reduce((sum, c) => sum + c.totalPurchases, 0),
    avgTicket:
      filteredCustomers.length > 0
        ? filteredCustomers.reduce((sum, c) => sum + c.averageTicket, 0) / filteredCustomers.length
        : 0,
  }

  return (
    <div className="p-6 h-full flex flex-col space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-slate-800 dark:text-slate-100">Gestión de Clientes</h1>
          <p className="text-slate-600 dark:text-slate-400">Administra tu base de clientes y analiza sus compras</p>
        </div>
        <div className="flex gap-3">
          <Button variant="outline" onClick={handleExportCustomers} className="bg-transparent">
            <Download className="w-4 h-4 mr-2" />
            Exportar
          </Button>
          <Button onClick={handleCreateCustomer} className="bg-green-500 hover:bg-green-600">
            <Plus className="w-4 h-4 mr-2" />
            Nuevo Cliente
          </Button>
        </div>
      </div>

      {/* Métricas rápidas */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900 rounded-lg flex items-center justify-center">
                <Users className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              </div>
              <div>
                <p className="text-sm text-slate-600 dark:text-slate-400">Total Clientes</p>
                <p className="text-xl font-bold text-slate-800 dark:text-slate-100">{metrics.total}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-green-100 dark:bg-green-900 rounded-lg flex items-center justify-center">
                <TrendingUp className="w-5 h-5 text-green-600 dark:text-green-400" />
              </div>
              <div>
                <p className="text-sm text-slate-600 dark:text-slate-400">Activos</p>
                <p className="text-xl font-bold text-slate-800 dark:text-slate-100">{metrics.active}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-purple-100 dark:bg-purple-900 rounded-lg flex items-center justify-center">
                <Star className="w-5 h-5 text-purple-600 dark:text-purple-400" />
              </div>
              <div>
                <p className="text-sm text-slate-600 dark:text-slate-400">VIP</p>
                <p className="text-xl font-bold text-slate-800 dark:text-slate-100">{metrics.vip}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-yellow-100 dark:bg-yellow-900 rounded-lg flex items-center justify-center">
                <DollarSign className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />
              </div>
              <div>
                <p className="text-sm text-slate-600 dark:text-slate-400">Facturación</p>
                <p className="text-xl font-bold text-slate-800 dark:text-slate-100">
                  ${metrics.totalRevenue.toLocaleString("es-AR")}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-indigo-100 dark:bg-indigo-900 rounded-lg flex items-center justify-center">
                <CreditCard className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              </div>
              <div>
                <p className="text-sm text-slate-600 dark:text-slate-400">Ticket Promedio</p>
                <p className="text-xl font-bold text-slate-800 dark:text-slate-100">
                  ${Math.round(metrics.avgTicket).toLocaleString("es-AR")}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col">
        <div className="flex items-center justify-between mb-6">
          <TabsList className="grid grid-cols-2 w-80">
            <TabsTrigger value="customers">Lista de Clientes</TabsTrigger>
            <TabsTrigger value="sales">Ventas Recientes</TabsTrigger>
          </TabsList>

          {/* Filtros y búsqueda */}
          <div className="flex gap-4 items-center">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-slate-400 w-4 h-4" />
              <Input
                placeholder="Buscar por nombre, email, CUIT o ciudad..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10 w-80"
              />
            </div>

            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline" className="flex items-center gap-2 bg-transparent">
                  <Filter className="w-4 h-4" />
                  Filtros Avanzados
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl">
                <DialogHeader>
                  <DialogTitle>Filtros Avanzados</DialogTitle>
                  <DialogDescription>Aplica filtros específicos para encontrar clientes</DialogDescription>
                </DialogHeader>
                <div className="grid grid-cols-2 gap-4 py-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Categoría</label>
                    <Select
                      value={filters.category}
                      onValueChange={(value) => setFilters({ ...filters, category: value })}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Seleccionar categoría" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todas las categorías</SelectItem>
                        <SelectItem value="VIP">VIP</SelectItem>
                        <SelectItem value="Premium">Premium</SelectItem>
                        <SelectItem value="Regular">Regular</SelectItem>
                        <SelectItem value="Nuevo">Nuevo</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Tipo de Cliente</label>
                    <Select
                      value={filters.customerType}
                      onValueChange={(value) => setFilters({ ...filters, customerType: value })}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Seleccionar tipo" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todos los tipos</SelectItem>
                        <SelectItem value="A">Tipo A</SelectItem>
                        <SelectItem value="B">Tipo B</SelectItem>
                        <SelectItem value="C">Tipo C</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Estado</label>
                    <Select value={filters.status} onValueChange={(value) => setFilters({ ...filters, status: value })}>
                      <SelectTrigger>
                        <SelectValue placeholder="Seleccionar estado" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todos los estados</SelectItem>
                        <SelectItem value="active">Activo</SelectItem>
                        <SelectItem value="inactive">Inactivo</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Ciudad</label>
                    <Select value={filters.city} onValueChange={(value) => setFilters({ ...filters, city: value })}>
                      <SelectTrigger>
                        <SelectValue placeholder="Seleccionar ciudad" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todas las ciudades</SelectItem>
                        {cities.map((city) => (
                          <SelectItem key={city} value={city}>
                            {city}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Ordenar por</label>
                    <Select value={sortBy} onValueChange={setSortBy}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="name">Nombre</SelectItem>
                        <SelectItem value="totalPurchases">Total Compras</SelectItem>
                        <SelectItem value="lastPurchase">Última Compra</SelectItem>
                        <SelectItem value="averageTicket">Ticket Promedio</SelectItem>
                        <SelectItem value="registrationDate">Fecha Registro</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Orden</label>
                    <Select value={sortOrder} onValueChange={setSortOrder}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="asc">Ascendente</SelectItem>
                        <SelectItem value="desc">Descendente</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="flex justify-between">
                  <Button variant="outline" onClick={handleClearFilters}>
                    <X className="w-4 h-4 mr-2" />
                    Limpiar Filtros
                  </Button>
                  <Button onClick={() => {}}>Aplicar Filtros</Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        <TabsContent value="customers" className="flex-1 flex flex-col">
          <Card className="flex-1 overflow-hidden">
            <CardContent className="p-0">
              <div className="overflow-auto h-full">
                <Table>
                  <TableHeader className="sticky top-0 bg-white dark:bg-slate-800 z-10">
                    <TableRow>
                      <TableHead>Cliente</TableHead>
                      <TableHead>Contacto</TableHead>
                      <TableHead>CUIT</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Categoría</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead>Total Compras</TableHead>
                      <TableHead>Última Compra</TableHead>
                      <TableHead>Saldo</TableHead>
                      <TableHead className="w-16">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredCustomers.map((customer) => (
                      <TableRow
                        key={customer.id}
                        className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      >
                        <TableCell>
                          <div>
                            <div className="font-medium text-slate-800 dark:text-slate-100">{customer.name}</div>
                            <div className="text-sm text-slate-600 dark:text-slate-400 flex items-center gap-1">
                              <MapPin className="w-3 h-3" />
                              {customer.city}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="space-y-1">
                            <div className="text-sm flex items-center gap-1">
                              <Mail className="w-3 h-3" />
                              <span className="truncate max-w-40">{customer.email}</span>
                            </div>
                            <div className="text-sm flex items-center gap-1">
                              <Phone className="w-3 h-3" />
                              {customer.phone}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-sm">{customer.cuit}</TableCell>
                        <TableCell>{getCustomerTypeBadge(customer.customerType)}</TableCell>
                        <TableCell>{getCategoryBadge(customer.category)}</TableCell>
                        <TableCell>{getStatusBadge(customer.status)}</TableCell>
                        <TableCell className="font-mono font-semibold">
                          ${customer.totalPurchases.toLocaleString("es-AR")}
                        </TableCell>
                        <TableCell className="font-mono text-sm">{customer.lastPurchase}</TableCell>
                        <TableCell className="font-mono">
                          <span className={customer.currentBalance > 0 ? "text-red-600" : "text-green-600"}>
                            ${customer.currentBalance.toLocaleString("es-AR")}
                          </span>
                        </TableCell>
                        <TableCell>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="sm">
                                <MoreHorizontal className="w-4 h-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => handleEditCustomer(customer)}>
                                <Edit className="w-4 h-4 mr-2" />
                                Editar
                              </DropdownMenuItem>
                              <DropdownMenuItem>
                                <Eye className="w-4 h-4 mr-2" />
                                Ver Perfil
                              </DropdownMenuItem>
                              <DropdownMenuItem>
                                <History className="w-4 h-4 mr-2" />
                                Historial Compras
                              </DropdownMenuItem>
                              <DropdownMenuItem>
                                <CreditCard className="w-4 h-4 mr-2" />
                                Nueva Venta
                              </DropdownMenuItem>
                              <DropdownMenuItem>
                                <FileText className="w-4 h-4 mr-2" />
                                Estado de Cuenta
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="sales" className="flex-1 flex flex-col">
          <Card className="flex-1 overflow-hidden">
            <CardHeader>
              <CardTitle className="text-lg font-semibold text-slate-800 dark:text-slate-100">
                Ventas Recientes
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-auto h-full">
                <Table>
                  <TableHeader className="sticky top-0 bg-white dark:bg-slate-800 z-10">
                    <TableRow>
                      <TableHead>Cliente</TableHead>
                      <TableHead>Productos</TableHead>
                      <TableHead>Monto</TableHead>
                      <TableHead>Fecha</TableHead>
                      <TableHead>Comprobante</TableHead>
                      <TableHead>Método de Pago</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead className="w-16">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recentSales.map((sale) => (
                      <TableRow key={sale.id}>
                        <TableCell className="font-medium">{sale.customer}</TableCell>
                        <TableCell>
                          <div className="text-sm">
                            {sale.products.slice(0, 2).join(", ")}
                            {sale.products.length > 2 && <span className="text-slate-500">...</span>}
                          </div>
                        </TableCell>
                        <TableCell className="font-mono font-semibold">
                          ${sale.amount.toLocaleString("es-AR")}
                        </TableCell>
                        <TableCell className="font-mono text-sm">{sale.date}</TableCell>
                        <TableCell className="font-mono text-sm">{sale.invoice}</TableCell>
                        <TableCell>
                          <Badge variant="outline">{sale.paymentMethod}</Badge>
                        </TableCell>
                        <TableCell>{getPaymentStatusBadge(sale.status)}</TableCell>
                        <TableCell>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="sm">
                                <MoreHorizontal className="w-4 h-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem>
                                <Eye className="w-4 h-4 mr-2" />
                                Ver Detalle
                              </DropdownMenuItem>
                              <DropdownMenuItem>
                                <Download className="w-4 h-4 mr-2" />
                                Descargar PDF
                              </DropdownMenuItem>
                              <DropdownMenuItem>
                                <RefreshCw className="w-4 h-4 mr-2" />
                                Reimprimir
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Modal de cliente */}
      <CustomerModal customer={selectedCustomer} isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />
    </div>
  )
}
