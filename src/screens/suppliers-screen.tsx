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
import { formatCurrency, formatDate } from "@/lib/format"

const suppliers = [
  {
    id: 1,
    name: "Dell Technologies",
    contact: "Juan Pérez",
    email: "juan.perez@dell.com",
    phone: "+54 11 4555-0123",
    address: "Av. del Libertador 1234, Vicente López",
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
    phone: "+54 11 4555-0456",
    address: "Av. Córdoba 456, CABA",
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
    phone: "+54 11 4555-0789",
    address: "Parque Industrial Pilar, Lote 78",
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
    phone: "+54 11 4555-0321",
    address: "Av. Belgrano 321, CABA",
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
      <Badge className="bg-success-soft text-success hover:bg-success-soft">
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
        className: "bg-success-soft text-success hover:bg-success-soft",
      },
      shipped: {
        label: "Enviado",
        className: "bg-info-soft text-info hover:bg-info-soft",
      },
      pending: {
        label: "Pendiente",
        className: "bg-warning-soft text-warning hover:bg-warning-soft",
      },
    }
    const config = statusConfig[status] || statusConfig.pending
    return <Badge className={config.className}>{config.label}</Badge>
  }

  return (
    <div className="px-4 py-6 md:px-8 md:py-7 h-full flex flex-col bg-background">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold tracking-tight tabular tracking-tight text-foreground">Proveedores</h1>
        <Button onClick={handleAddSupplier} className="bg-primary hover:bg-primary/90">
          <Plus className="w-4 h-4 mr-2" />
          Nuevo proveedor
        </Button>
      </div>

      {/* Métricas rápidas */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-success-soft rounded-lg flex items-center justify-center">
                <Package className="w-5 h-5 text-success" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Proveedores activos</p>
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
              <div className="w-10 h-10 bg-info-soft rounded-lg flex items-center justify-center">
                <DollarSign className="w-5 h-5 text-info" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Órdenes este mes</p>
                <p className="text-xl font-bold text-foreground">{recentOrders.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-muted rounded-lg flex items-center justify-center">
                <Calendar className="w-5 h-5 text-muted-foreground" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Productos suministrados</p>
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
              <div className="w-10 h-10 bg-warning-soft rounded-lg flex items-center justify-center">
                <Package className="w-5 h-5 text-warning" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Valor total órdenes</p>
                <p className="text-xl font-bold text-foreground">
                  {formatCurrency(recentOrders.reduce((sum, o) => sum + o.amount, 0))}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col">
        <div className="flex items-center justify-between mb-6">
          <TabsList className="grid grid-cols-2 w-80">
            <TabsTrigger value="suppliers">Lista de proveedores</TabsTrigger>
            <TabsTrigger value="orders">Órdenes de compra</TabsTrigger>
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
                      <label className="text-sm font-medium text-foreground">Términos de pago</label>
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
                      <TableHead>Proveedor</TableHead>
                      <TableHead>Contacto</TableHead>
                      <TableHead>Categoría</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead>Productos</TableHead>
                      <TableHead>Términos Pago</TableHead>
                      <TableHead>Última orden</TableHead>
                      <TableHead>Rating</TableHead>
                      <TableHead className="w-16">Acciones</TableHead>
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
                        <TableCell className="tabular text-foreground">{supplier.productsSupplied}</TableCell>
                        <TableCell className="text-foreground">{supplier.paymentTerms}</TableCell>
                        <TableCell className="tabular text-sm text-foreground">{formatDate(supplier.lastOrder)}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <span className="text-warning">★</span>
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
                                Ver productos
                              </DropdownMenuItem>
                              <DropdownMenuItem className="text-destructive">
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
              <CardTitle className="text-base font-semibold text-foreground">Órdenes de compra recientes</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-auto h-full">
                <Table>
                  <TableHeader className="sticky top-0 bg-background z-10">
                    <TableRow>
                      <TableHead>Número de orden</TableHead>
                      <TableHead>Proveedor</TableHead>
                      <TableHead>Monto</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead>Fecha</TableHead>
                      <TableHead className="w-16">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recentOrders.map((order) => (
                      <TableRow key={order.id} className="hover:bg-muted/50">
                        <TableCell className="font-mono font-medium text-foreground">{order.orderNumber}</TableCell>
                        <TableCell className="font-medium text-foreground">{order.supplier}</TableCell>
                        <TableCell className="tabular font-semibold text-foreground">
                          {formatCurrency(order.amount)}
                        </TableCell>
                        <TableCell>{getOrderStatusBadge(order.status)}</TableCell>
                        <TableCell className="tabular text-sm text-foreground">{formatDate(order.date)}</TableCell>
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
                                Ver detalles
                              </DropdownMenuItem>
                              <DropdownMenuItem>
                                <Package className="w-4 h-4 mr-2" />
                                Rastrear envío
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
