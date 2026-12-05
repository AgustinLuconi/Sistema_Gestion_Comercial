import { useState, useMemo } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  Plus,
  Search,
  Filter,
  MoreHorizontal,
  Edit,
  Trash2,
  Phone,
  Mail,
  MapPin,
  Package,
  DollarSign,
  Calendar,
  X,
} from "lucide-react"
import { SupplierModal } from "./supplier-modal"

const suppliers = [
  {
    id: 1,
    name: "Dell Technologies",
    contact: "Juan Pérez",
    email: "juan.perez@dell.com",
    phone: "+1-800-555-0123",
    address: "Av. Tecnología 123, Ciudad Tech",
    status: "active",
    paymentTerms: "30 días",
    productsSupplied: 45,
    totalOrders: 128,
    lastOrder: "2024-01-15",
    rating: 4.8,
    category: "Tecnología",
  },
  {
    id: 2,
    name: "Logitech International",
    contact: "María González",
    email: "maria.gonzalez@logitech.com",
    phone: "+1-800-555-0456",
    address: "Calle Periféricos 456, Tech Park",
    status: "active",
    paymentTerms: "15 días",
    productsSupplied: 23,
    totalOrders: 89,
    lastOrder: "2024-01-12",
    rating: 4.6,
    category: "Periféricos",
  },
  {
    id: 3,
    name: "Canon Inc.",
    contact: "Roberto Silva",
    email: "roberto.silva@canon.com",
    phone: "+1-800-555-0789",
    address: "Zona Industrial 789, Print City",
    status: "active",
    paymentTerms: "45 días",
    productsSupplied: 18,
    totalOrders: 67,
    lastOrder: "2024-01-10",
    rating: 4.4,
    category: "Impresión",
  },
  {
    id: 4,
    name: "Samsung Electronics",
    contact: "Ana Martínez",
    email: "ana.martinez@samsung.com",
    phone: "+1-800-555-0321",
    address: "Distrito Digital 321, Smart Zone",
    status: "inactive",
    paymentTerms: "30 días",
    productsSupplied: 31,
    totalOrders: 45,
    lastOrder: "2023-12-20",
    rating: 4.2,
    category: "Electrónicos",
  },
]

const recentOrders = [
  {
    id: 1,
    supplier: "Dell Technologies",
    orderNumber: "ORD-2024-001",
    amount: 45000,
    status: "delivered",
    date: "2024-01-15",
  },
  {
    id: 2,
    supplier: "Logitech International",
    orderNumber: "ORD-2024-002",
    amount: 12500,
    status: "pending",
    date: "2024-01-12",
  },
  { id: 3, supplier: "Canon Inc.", orderNumber: "ORD-2024-003", amount: 8900, status: "shipped", date: "2024-01-10" },
  {
    id: 4,
    supplier: "Dell Technologies",
    orderNumber: "ORD-2024-004",
    amount: 67000,
    status: "delivered",
    date: "2024-01-08",
  },
]

const categories = ["Todas", "Tecnología", "Periféricos", "Impresión", "Electrónicos"]
const statuses = ["Todos", "active", "inactive"]
const paymentTerms = ["Todos", "15 días", "30 días", "45 días", "60 días"]

export function SuppliersScreen() {
  const [searchTerm, setSearchTerm] = useState("")
  const [selectedSupplier, setSelectedSupplier] = useState(null)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [activeTab, setActiveTab] = useState("suppliers")
  const [isFilterOpen, setIsFilterOpen] = useState(false)
  const [filters, setFilters] = useState({
    category: "Todas",
    status: "Todos",
    paymentTerms: "Todos",
  })

  const filteredSuppliers = useMemo(() => {
    return suppliers.filter((supplier) => {
      const matchesSearch =
        supplier.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        supplier.contact.toLowerCase().includes(searchTerm.toLowerCase()) ||
        supplier.category.toLowerCase().includes(searchTerm.toLowerCase())

      const matchesCategory = filters.category === "Todas" || supplier.category === filters.category
      const matchesStatus = filters.status === "Todos" || supplier.status === filters.status
      const matchesPaymentTerms = filters.paymentTerms === "Todos" || supplier.paymentTerms === filters.paymentTerms

      return matchesSearch && matchesCategory && matchesStatus && matchesPaymentTerms
    })
  }, [searchTerm, filters])

  const handleEditSupplier = (supplier) => {
    setSelectedSupplier(supplier)
    setIsModalOpen(true)
  }

  const handleAddSupplier = () => {
    setSelectedSupplier(null)
    setIsModalOpen(true)
  }

  const clearFilters = () => {
    setFilters({
      category: "Todas",
      status: "Todos",
      paymentTerms: "Todos",
    })
  }

  const activeFiltersCount = Object.values(filters).filter((value) => value !== "Todos").length

  const getStatusBadge = (status: string) => {
    return status === "active" ? (
      <Badge className="bg-green-100 text-green-800 hover:bg-green-100 dark:bg-green-900 dark:text-green-200">
        Activo
      </Badge>
    ) : (
      <Badge variant="secondary">Inactivo</Badge>
    )
  }

  const getOrderStatusBadge = (status: string) => {
    const statusConfig = {
      delivered: {
        label: "Entregado",
        className: "bg-green-100 text-green-800 hover:bg-green-100 dark:bg-green-900 dark:text-green-200",
      },
      shipped: {
        label: "Enviado",
        className: "bg-blue-100 text-blue-800 hover:bg-blue-100 dark:bg-blue-900 dark:text-blue-200",
      },
      pending: {
        label: "Pendiente",
        className: "bg-yellow-100 text-yellow-800 hover:bg-yellow-100 dark:bg-yellow-900 dark:text-yellow-200",
      },
    }
    const config = statusConfig[status] || statusConfig.pending
    return <Badge className={config.className}>{config.label}</Badge>
  }

  return (
    <div className="p-6 h-full flex flex-col bg-background">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-3xl font-bold text-foreground">Proveedores</h1>
        <Button onClick={handleAddSupplier} className="bg-green-500 hover:bg-green-600">
          <Plus className="w-4 h-4 mr-2" />
          Añadir Proveedor
        </Button>
      </div>

      {/* Métricas rápidas */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-green-100 dark:bg-green-900 rounded-lg flex items-center justify-center">
                <Package className="w-5 h-5 text-green-600 dark:text-green-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Proveedores Activos</p>
                <p className="text-xl font-bold text-foreground">
                  {suppliers.filter((s) => s.status === "active").length}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900 rounded-lg flex items-center justify-center">
                <DollarSign className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Órdenes Este Mes</p>
                <p className="text-xl font-bold text-foreground">{recentOrders.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-slate-100 dark:bg-slate-800 rounded-lg flex items-center justify-center">
                <Calendar className="w-5 h-5 text-slate-600 dark:text-slate-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Productos Suministrados</p>
                <p className="text-xl font-bold text-foreground">
                  {suppliers.reduce((sum, s) => sum + s.productsSupplied, 0)}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-yellow-100 dark:bg-yellow-900 rounded-lg flex items-center justify-center">
                <Package className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Valor Total Órdenes</p>
                <p className="text-xl font-bold text-foreground">
                  ${recentOrders.reduce((sum, o) => sum + o.amount, 0).toLocaleString()}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col">
        <div className="flex items-center justify-between mb-6">
          <TabsList className="grid grid-cols-2 w-80">
            <TabsTrigger value="suppliers">Lista de Proveedores</TabsTrigger>
            <TabsTrigger value="orders">Órdenes de Compra</TabsTrigger>
          </TabsList>

          {/* Barra de búsqueda y filtros */}
          <div className="flex gap-4">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
              <Input
                placeholder="Buscar por nombre, contacto o categoría..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10 w-80"
              />
            </div>
            <Popover open={isFilterOpen} onOpenChange={setIsFilterOpen}>
              <PopoverTrigger asChild>
                <Button variant="outline" className="flex items-center gap-2 bg-transparent">
                  <Filter className="w-4 h-4" />
                  Filtros
                  {activeFiltersCount > 0 && (
                    <Badge variant="secondary" className="ml-1">
                      {activeFiltersCount}
                    </Badge>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80" align="end">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="font-medium text-foreground">Filtros</h4>
                    {activeFiltersCount > 0 && (
                      <Button variant="ghost" size="sm" onClick={clearFilters}>
                        <X className="w-4 h-4 mr-1" />
                        Limpiar
                      </Button>
                    )}
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="text-sm font-medium text-foreground">Categoría</label>
                      <Select
                        value={filters.category}
                        onValueChange={(value) => setFilters((prev) => ({ ...prev, category: value }))}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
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
                      <label className="text-sm font-medium text-foreground">Estado</label>
                      <Select
                        value={filters.status}
                        onValueChange={(value) => setFilters((prev) => ({ ...prev, status: value }))}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Todos">Todos</SelectItem>
                          <SelectItem value="active">Activo</SelectItem>
                          <SelectItem value="inactive">Inactivo</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <label className="text-sm font-medium text-foreground">Términos de Pago</label>
                      <Select
                        value={filters.paymentTerms}
                        onValueChange={(value) => setFilters((prev) => ({ ...prev, paymentTerms: value }))}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {paymentTerms.map((term) => (
                            <SelectItem key={term} value={term}>
                              {term}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </div>

        <TabsContent value="suppliers" className="flex-1 flex flex-col space-y-0">
          <Card className="flex-1 overflow-hidden">
            <CardContent className="p-0">
              <div className="overflow-auto h-full">
                <Table>
                  <TableHeader className="sticky top-0 bg-background z-10">
                    <TableRow>
                      <TableHead className="text-foreground">Proveedor</TableHead>
                      <TableHead className="text-foreground">Contacto</TableHead>
                      <TableHead className="text-foreground">Categoría</TableHead>
                      <TableHead className="text-foreground">Estado</TableHead>
                      <TableHead className="text-foreground">Productos</TableHead>
                      <TableHead className="text-foreground">Términos Pago</TableHead>
                      <TableHead className="text-foreground">Última Orden</TableHead>
                      <TableHead className="text-foreground">Rating</TableHead>
                      <TableHead className="w-16 text-foreground">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredSuppliers.map((supplier) => (
                      <TableRow key={supplier.id} className="hover:bg-muted/50">
                        <TableCell>
                          <div>
                            <div className="font-medium text-foreground">{supplier.name}</div>
                            <div className="text-sm text-muted-foreground flex items-center gap-1">
                              <MapPin className="w-3 h-3" />
                              {supplier.address.split(",")[0]}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div>
                            <div className="font-medium text-foreground">{supplier.contact}</div>
                            <div className="text-sm text-muted-foreground flex items-center gap-1">
                              <Mail className="w-3 h-3" />
                              {supplier.email}
                            </div>
                            <div className="text-sm text-muted-foreground flex items-center gap-1">
                              <Phone className="w-3 h-3" />
                              {supplier.phone}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-foreground">
                            {supplier.category}
                          </Badge>
                        </TableCell>
                        <TableCell>{getStatusBadge(supplier.status)}</TableCell>
                        <TableCell className="font-mono text-foreground">{supplier.productsSupplied}</TableCell>
                        <TableCell className="text-foreground">{supplier.paymentTerms}</TableCell>
                        <TableCell className="font-mono text-sm text-foreground">{supplier.lastOrder}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <span className="text-yellow-500">★</span>
                            <span className="font-medium text-foreground">{supplier.rating}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="sm">
                                <MoreHorizontal className="w-4 h-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => handleEditSupplier(supplier)}>
                                <Edit className="w-4 h-4 mr-2" />
                                Editar
                              </DropdownMenuItem>
                              <DropdownMenuItem>
                                <Package className="w-4 h-4 mr-2" />
                                Ver Productos
                              </DropdownMenuItem>
                              <DropdownMenuItem className="text-red-600 dark:text-red-400">
                                <Trash2 className="w-4 h-4 mr-2" />
                                Desactivar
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

        <TabsContent value="orders" className="flex-1 flex flex-col space-y-0">
          <Card className="flex-1 overflow-hidden">
            <CardHeader>
              <CardTitle className="text-lg font-semibold text-foreground">Órdenes de Compra Recientes</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-auto h-full">
                <Table>
                  <TableHeader className="sticky top-0 bg-background z-10">
                    <TableRow>
                      <TableHead className="text-foreground">Número de Orden</TableHead>
                      <TableHead className="text-foreground">Proveedor</TableHead>
                      <TableHead className="text-foreground">Monto</TableHead>
                      <TableHead className="text-foreground">Estado</TableHead>
                      <TableHead className="text-foreground">Fecha</TableHead>
                      <TableHead className="w-16 text-foreground">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recentOrders.map((order) => (
                      <TableRow key={order.id} className="hover:bg-muted/50">
                        <TableCell className="font-mono font-medium text-foreground">{order.orderNumber}</TableCell>
                        <TableCell className="font-medium text-foreground">{order.supplier}</TableCell>
                        <TableCell className="font-mono font-semibold text-foreground">
                          ${order.amount.toLocaleString()}
                        </TableCell>
                        <TableCell>{getOrderStatusBadge(order.status)}</TableCell>
                        <TableCell className="font-mono text-sm text-foreground">{order.date}</TableCell>
                        <TableCell>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="sm">
                                <MoreHorizontal className="w-4 h-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem>
                                <Edit className="w-4 h-4 mr-2" />
                                Ver Detalles
                              </DropdownMenuItem>
                              <DropdownMenuItem>
                                <Package className="w-4 h-4 mr-2" />
                                Rastrear Envío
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

      {/* Modal de proveedor */}
      <SupplierModal supplier={selectedSupplier} isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />
    </div>
  )
}
