import { useState, useMemo } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Progress } from "@/components/ui/progress"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
} from "@/components/ui/dialog"
import { Alert, AlertDescription } from "@/components/ui/alert"
import {
  Plus,
  Search,
  Filter,
  MoreHorizontal,
  Edit,
  Eye,
  Send,
  Check,
  X,
  Package,
  Clock,
  Truck,
  AlertCircle,
  FileText,
  Download,
  RefreshCw,
  CheckCircle,
  XCircle,
  MessageSquare,
  DollarSign,
  TrendingUp,
  Zap,
  AlertTriangle,
} from "lucide-react"
import { PurchaseOrderModal } from "./purchase-order-modal"
import { PurchaseOrderDetails } from "./purchase-order-details"
import { ReceiveOrderModal } from "./receive-order-modal"

const purchaseOrders = [
  {
    id: 1,
    orderNumber: "PO-2024-001",
    supplier: "Dell Technologies",
    supplierContact: "juan.perez@dell.com",
    status: "delivered",
    priority: "medium",
    totalAmount: 45000,
    itemsCount: 5,
    createdDate: "2024-01-10",
    expectedDate: "2024-01-20",
    deliveredDate: "2024-01-18",
    createdBy: "Admin",
    approvedBy: "Manager",
    notes: "Orden urgente para reposición de stock",
    trackingNumber: "DELL123456789",
    paymentTerms: "30 días",
    currency: "ARS",
    items: [
      {
        id: 1,
        product: "Laptop Dell XPS 13",
        sku: "LAP001",
        quantity: 10,
        unitPrice: 4200,
        total: 42000,
        received: 10,
      },
      { id: 2, product: "Mouse Dell", sku: "MOU001", quantity: 15, unitPrice: 200, total: 3000, received: 15 },
    ],
  },
  {
    id: 2,
    orderNumber: "PO-2024-002",
    supplier: "Logitech International",
    supplierContact: "maria.gonzalez@logitech.com",
    status: "pending_approval",
    priority: "high",
    totalAmount: 12500,
    itemsCount: 3,
    createdDate: "2024-01-15",
    expectedDate: "2024-01-25",
    deliveredDate: null,
    createdBy: "Juan Pérez",
    approvedBy: null,
    notes: "Solicitud de compra para nueva línea de productos",
    trackingNumber: null,
    paymentTerms: "15 días",
    currency: "ARS",
    items: [
      {
        id: 1,
        product: "Mouse Logitech MX Master",
        sku: "MOU003",
        quantity: 25,
        unitPrice: 400,
        total: 10000,
        received: 0,
      },
      { id: 2, product: "Teclado Logitech", sku: "TEC001", quantity: 10, unitPrice: 250, total: 2500, received: 0 },
    ],
  },
  {
    id: 3,
    orderNumber: "PO-2024-003",
    supplier: "Canon Inc.",
    supplierContact: "roberto.silva@canon.com",
    status: "in_transit",
    priority: "low",
    totalAmount: 8900,
    itemsCount: 2,
    createdDate: "2024-01-12",
    expectedDate: "2024-01-22",
    deliveredDate: null,
    createdBy: "Admin",
    approvedBy: "Admin",
    notes: "",
    trackingNumber: "CAN789012345",
    paymentTerms: "45 días",
    currency: "ARS",
    items: [
      {
        id: 1,
        product: "Impresora Canon PIXMA",
        sku: "IMP005",
        quantity: 5,
        unitPrice: 1780,
        total: 8900,
        received: 0,
      },
    ],
  },
  {
    id: 4,
    orderNumber: "PO-2024-004",
    supplier: "Samsung Electronics",
    supplierContact: "ana.martinez@samsung.com",
    status: "draft",
    priority: "medium",
    totalAmount: 22500,
    itemsCount: 4,
    createdDate: "2024-01-16",
    expectedDate: "2024-01-26",
    deliveredDate: null,
    createdBy: "Juan Pérez",
    approvedBy: null,
    notes: "Borrador - revisar precios antes de enviar",
    trackingNumber: null,
    paymentTerms: "30 días",
    currency: "ARS",
    items: [
      {
        id: 1,
        product: 'Monitor Samsung 24"',
        sku: "MON012",
        quantity: 10,
        unitPrice: 2250,
        total: 22500,
        received: 0,
      },
    ],
  },
  {
    id: 5,
    orderNumber: "PO-2024-005",
    supplier: "HP Inc.",
    supplierContact: "carlos.ruiz@hp.com",
    status: "overdue",
    priority: "high",
    totalAmount: 35600,
    itemsCount: 3,
    createdDate: "2023-12-20",
    expectedDate: "2024-01-05",
    deliveredDate: null,
    createdBy: "Admin",
    approvedBy: "Manager",
    notes: "URGENTE - Cliente esperando",
    trackingNumber: "HP555666777",
    paymentTerms: "20 días",
    currency: "ARS",
    items: [
      { id: 1, product: "Laptop HP EliteBook", sku: "LAP010", quantity: 8, unitPrice: 3800, total: 30400, received: 0 },
      { id: 2, product: "Cargador HP", sku: "CAR001", quantity: 8, unitPrice: 650, total: 5200, received: 0 },
    ],
  },
]

const statusConfig = {
  draft: { label: "Borrador", color: "bg-gray-100 text-gray-800", icon: Edit, priority: 1 },
  pending_approval: { label: "Pendiente Aprobación", color: "bg-yellow-100 text-yellow-800", icon: Clock, priority: 2 },
  approved: { label: "Aprobada", color: "bg-blue-100 text-blue-800", icon: Check, priority: 3 },
  sent: { label: "Enviada", color: "bg-purple-100 text-purple-800", icon: Send, priority: 4 },
  confirmed: { label: "Confirmada", color: "bg-indigo-100 text-indigo-800", icon: FileText, priority: 5 },
  in_transit: { label: "En Tránsito", color: "bg-orange-100 text-orange-800", icon: Truck, priority: 6 },
  partially_received: { label: "Recibida Parcial", color: "bg-cyan-100 text-cyan-800", icon: Package, priority: 7 },
  delivered: { label: "Entregada", color: "bg-green-100 text-green-800", icon: CheckCircle, priority: 8 },
  cancelled: { label: "Cancelada", color: "bg-red-100 text-red-800", icon: XCircle, priority: 9 },
  overdue: { label: "Vencida", color: "bg-red-200 text-red-900", icon: AlertTriangle, priority: 10 },
}

const priorityConfig = {
  low: { label: "Baja", color: "bg-slate-100 text-slate-800", icon: "○" },
  medium: { label: "Media", color: "bg-yellow-100 text-yellow-800", icon: "◐" },
  high: { label: "Alta", color: "bg-red-100 text-red-800", icon: "●" },
}

export function PurchaseOrdersScreen() {
  const [searchTerm, setSearchTerm] = useState("")
  const [selectedOrder, setSelectedOrder] = useState(null)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isDetailsOpen, setIsDetailsOpen] = useState(false)
  const [isReceiveModalOpen, setIsReceiveModalOpen] = useState(false)
  const [activeTab, setActiveTab] = useState("all")
  const [filters, setFilters] = useState({
    status: "all",
    supplier: "all",
    priority: "all",
    dateRange: "all",
  })
  const [sortBy, setSortBy] = useState("createdDate")
  const [sortOrder, setSortOrder] = useState("desc")
  const [bulkAction, setBulkAction] = useState("")
  const [selectedOrders, setSelectedOrders] = useState([])
  const [showComments, setShowComments] = useState({})

  // Filtered and sorted orders
  const filteredOrders = useMemo(() => {
    const filtered = purchaseOrders.filter((order) => {
      const matchesSearch =
        order.orderNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        order.supplier.toLowerCase().includes(searchTerm.toLowerCase()) ||
        order.supplierContact.toLowerCase().includes(searchTerm.toLowerCase())

      const matchesTab =
        activeTab === "all" ||
        (activeTab === "pending" && ["draft", "pending_approval", "approved"].includes(order.status)) ||
        (activeTab === "active" && ["sent", "confirmed", "in_transit"].includes(order.status)) ||
        (activeTab === "completed" && ["delivered", "cancelled"].includes(order.status)) ||
        (activeTab === "urgent" && (order.priority === "high" || order.status === "overdue"))

      const matchesFilters =
        (filters.status === "all" || order.status === filters.status) &&
        (filters.supplier === "all" || order.supplier === filters.supplier) &&
        (filters.priority === "all" || order.priority === filters.priority)

      return matchesSearch && matchesTab && matchesFilters
    })

    // Sort orders
    filtered.sort((a, b) => {
      let aValue = a[sortBy]
      let bValue = b[sortBy]

      if (sortBy === "totalAmount" || sortBy === "itemsCount") {
        aValue = Number(aValue)
        bValue = Number(bValue)
      }

      if (sortBy === "status") {
        aValue = statusConfig[aValue]?.priority || 0
        bValue = statusConfig[bValue]?.priority || 0
      }

      if (sortOrder === "asc") {
        return aValue < bValue ? -1 : aValue > bValue ? 1 : 0
      } else {
        return aValue > bValue ? -1 : aValue < bValue ? 1 : 0
      }
    })

    return filtered
  }, [purchaseOrders, searchTerm, activeTab, filters, sortBy, sortOrder])

  const handleCreateOrder = () => {
    setSelectedOrder(null)
    setIsModalOpen(true)
  }

  const handleEditOrder = (order) => {
    setSelectedOrder(order)
    setIsModalOpen(true)
  }

  const handleViewDetails = (order) => {
    setSelectedOrder(order)
    setIsDetailsOpen(true)
  }

  const handleReceiveOrder = (order) => {
    setSelectedOrder(order)
    setIsReceiveModalOpen(true)
  }

  const handleBulkAction = () => {
    if (!bulkAction || selectedOrders.length === 0) return

    console.log(`Ejecutando acción: ${bulkAction} en órdenes:`, selectedOrders)

    // Lógica para acciones masivas
    switch (bulkAction) {
      case "approve":
        console.log("Aprobando órdenes seleccionadas")
        break
      case "send":
        console.log("Enviando órdenes seleccionadas")
        break
      case "cancel":
        console.log("Cancelando órdenes seleccionadas")
        break
      case "export":
        handleExportSelected()
        break
    }

    setBulkAction("")
    setSelectedOrders([])
  }

  const handleExportSelected = () => {
    const ordersToExport = purchaseOrders.filter((order) => selectedOrders.includes(order.id))
    const csvContent = [
      ["Número", "Proveedor", "Estado", "Monto", "Fecha Creación", "Fecha Esperada"].join(","),
      ...ordersToExport.map((order) =>
        [
          order.orderNumber,
          order.supplier,
          statusConfig[order.status]?.label,
          order.totalAmount,
          order.createdDate,
          order.expectedDate,
        ].join(","),
      ),
    ].join("\n")

    const blob = new Blob([csvContent], { type: "text/csv" })
    const url = window.URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = "ordenes_seleccionadas.csv"
    a.click()
    window.URL.revokeObjectURL(url)
  }

  const handleSelectOrder = (orderId) => {
    setSelectedOrders((prev) => (prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId]))
  }

  const handleSelectAll = () => {
    if (selectedOrders.length === filteredOrders.length) {
      setSelectedOrders([])
    } else {
      setSelectedOrders(filteredOrders.map((order) => order.id))
    }
  }

  const getStatusBadge = (status: string) => {
    const config = statusConfig[status] || statusConfig.draft
    const Icon = config.icon
    return (
      <Badge className={`${config.color} hover:${config.color} flex items-center gap-1`}>
        <Icon className="w-3 h-3" />
        {config.label}
      </Badge>
    )
  }

  const getPriorityBadge = (priority: string) => {
    const config = priorityConfig[priority] || priorityConfig.medium
    return (
      <Badge className={`${config.color} hover:${config.color} flex items-center gap-1`}>
        <span>{config.icon}</span>
        {config.label}
      </Badge>
    )
  }

  const getProgressPercentage = (order) => {
    const totalItems = order.items.reduce((sum, item) => sum + item.quantity, 0)
    const receivedItems = order.items.reduce((sum, item) => sum + (item.received || 0), 0)
    return totalItems > 0 ? Math.round((receivedItems / totalItems) * 100) : 0
  }

  const isOverdue = (order) => {
    const today = new Date().toISOString().split("T")[0]
    return order.expectedDate < today && !order.deliveredDate && order.status !== "cancelled"
  }

  // Get unique suppliers for filter
  const suppliers = [...new Set(purchaseOrders.map((order) => order.supplier))]

  // Métricas para el dashboard
  const metrics = {
    total: filteredOrders.length,
    pending: filteredOrders.filter((o) => ["draft", "pending_approval", "approved"].includes(o.status)).length,
    active: filteredOrders.filter((o) => ["sent", "confirmed", "in_transit"].includes(o.status)).length,
    overdue: filteredOrders.filter((o) => o.status === "overdue" || isOverdue(o)).length,
    totalValue: filteredOrders.reduce((sum, o) => sum + o.totalAmount, 0),
    avgValue:
      filteredOrders.length > 0 ? filteredOrders.reduce((sum, o) => sum + o.totalAmount, 0) / filteredOrders.length : 0,
  }

  return (
    <div className="p-6 h-full flex flex-col space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-slate-800 dark:text-slate-100">Órdenes de Compra</h1>
          <p className="text-slate-600 dark:text-slate-400">
            Gestiona tus órdenes de compra y seguimiento de proveedores
          </p>
        </div>
        <div className="flex gap-3">
          <Button variant="outline" onClick={() => {}} className="bg-transparent">
            <Download className="w-4 h-4 mr-2" />
            Exportar Todo
          </Button>
          <Button onClick={handleCreateOrder} className="bg-green-500 hover:bg-green-600">
            <Plus className="w-4 h-4 mr-2" />
            Nueva Orden
          </Button>
        </div>
      </div>

      {/* Métricas rápidas */}
      <div className="grid grid-cols-1 md:grid-cols-6 gap-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900 rounded-lg flex items-center justify-center">
                <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              </div>
              <div>
                <p className="text-sm text-slate-600 dark:text-slate-400">Total Órdenes</p>
                <p className="text-xl font-bold text-slate-800 dark:text-slate-100">{metrics.total}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-yellow-100 dark:bg-yellow-900 rounded-lg flex items-center justify-center">
                <Clock className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />
              </div>
              <div>
                <p className="text-sm text-slate-600 dark:text-slate-400">Pendientes</p>
                <p className="text-xl font-bold text-slate-800 dark:text-slate-100">{metrics.pending}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-orange-100 dark:bg-orange-900 rounded-lg flex items-center justify-center">
                <Truck className="w-5 h-5 text-orange-600 dark:text-orange-400" />
              </div>
              <div>
                <p className="text-sm text-slate-600 dark:text-slate-400">En Proceso</p>
                <p className="text-xl font-bold text-slate-800 dark:text-slate-100">{metrics.active}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-red-100 dark:bg-red-900 rounded-lg flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />
              </div>
              <div>
                <p className="text-sm text-slate-600 dark:text-slate-400">Vencidas</p>
                <p className="text-xl font-bold text-slate-800 dark:text-slate-100">{metrics.overdue}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-green-100 dark:bg-green-900 rounded-lg flex items-center justify-center">
                <DollarSign className="w-5 h-5 text-green-600 dark:text-green-400" />
              </div>
              <div>
                <p className="text-sm text-slate-600 dark:text-slate-400">Valor Total</p>
                <p className="text-xl font-bold text-slate-800 dark:text-slate-100">
                  ${metrics.totalValue.toLocaleString()}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-purple-100 dark:bg-purple-900 rounded-lg flex items-center justify-center">
                <TrendingUp className="w-5 h-5 text-purple-600 dark:text-purple-400" />
              </div>
              <div>
                <p className="text-sm text-slate-600 dark:text-slate-400">Promedio</p>
                <p className="text-xl font-bold text-slate-800 dark:text-slate-100">
                  ${Math.round(metrics.avgValue).toLocaleString()}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Alertas de órdenes vencidas */}
      {metrics.overdue > 0 && (
        <Alert className="border-red-200 bg-red-50 dark:bg-red-900/20">
          <AlertTriangle className="h-4 w-4 text-red-600" />
          <AlertDescription className="text-red-800 dark:text-red-200">
            Tienes {metrics.overdue} órdenes vencidas que requieren atención inmediata.
          </AlertDescription>
        </Alert>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col">
        <div className="flex items-center justify-between mb-6">
          <TabsList className="grid grid-cols-5 w-[600px]">
            <TabsTrigger value="all">Todas</TabsTrigger>
            <TabsTrigger value="pending">Pendientes</TabsTrigger>
            <TabsTrigger value="active">En Proceso</TabsTrigger>
            <TabsTrigger value="completed">Completadas</TabsTrigger>
            <TabsTrigger value="urgent" className="text-red-600">
              <Zap className="w-4 h-4 mr-1" />
              Urgentes
            </TabsTrigger>
          </TabsList>

          {/* Controles de búsqueda y filtros */}
          <div className="flex gap-4 items-center">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-slate-400 w-4 h-4" />
              <Input
                placeholder="Buscar por número, proveedor..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10 w-80"
              />
            </div>

            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline" className="flex items-center gap-2 bg-transparent">
                  <Filter className="w-4 h-4" />
                  Filtros
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl">
                <DialogHeader>
                  <DialogTitle>Filtros Avanzados</DialogTitle>
                  <DialogDescription>Personaliza tu vista de órdenes de compra</DialogDescription>
                </DialogHeader>
                <div className="grid grid-cols-2 gap-4 py-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Estado</label>
                    <Select value={filters.status} onValueChange={(value) => setFilters({ ...filters, status: value })}>
                      <SelectTrigger>
                        <SelectValue placeholder="Todos los estados" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todos los estados</SelectItem>
                        {Object.entries(statusConfig).map(([key, config]) => (
                          <SelectItem key={key} value={key}>
                            {config.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Proveedor</label>
                    <Select
                      value={filters.supplier}
                      onValueChange={(value) => setFilters({ ...filters, supplier: value })}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Todos los proveedores" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todos los proveedores</SelectItem>
                        {suppliers.map((supplier) => (
                          <SelectItem key={supplier} value={supplier}>
                            {supplier}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Prioridad</label>
                    <Select
                      value={filters.priority}
                      onValueChange={(value) => setFilters({ ...filters, priority: value })}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Todas las prioridades" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todas las prioridades</SelectItem>
                        <SelectItem value="high">Alta</SelectItem>
                        <SelectItem value="medium">Media</SelectItem>
                        <SelectItem value="low">Baja</SelectItem>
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
                        <SelectItem value="createdDate">Fecha Creación</SelectItem>
                        <SelectItem value="expectedDate">Fecha Esperada</SelectItem>
                        <SelectItem value="totalAmount">Monto Total</SelectItem>
                        <SelectItem value="status">Estado</SelectItem>
                        <SelectItem value="supplier">Proveedor</SelectItem>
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
                  <Button
                    variant="outline"
                    onClick={() => setFilters({ status: "all", supplier: "all", priority: "all", dateRange: "all" })}
                  >
                    <X className="w-4 h-4 mr-2" />
                    Limpiar
                  </Button>
                  <Button onClick={() => {}}>Aplicar Filtros</Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        {/* Acciones masivas */}
        {selectedOrders.length > 0 && (
          <div className="flex items-center gap-4 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg mb-4">
            <span className="text-sm font-medium">{selectedOrders.length} órdenes seleccionadas</span>
            <Select value={bulkAction} onValueChange={setBulkAction}>
              <SelectTrigger className="w-48">
                <SelectValue placeholder="Seleccionar acción" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="approve">Aprobar seleccionadas</SelectItem>
                <SelectItem value="send">Enviar seleccionadas</SelectItem>
                <SelectItem value="cancel">Cancelar seleccionadas</SelectItem>
                <SelectItem value="export">Exportar seleccionadas</SelectItem>
              </SelectContent>
            </Select>
            <Button onClick={handleBulkAction} disabled={!bulkAction}>
              Ejecutar
            </Button>
            <Button variant="outline" onClick={() => setSelectedOrders([])}>
              Limpiar selección
            </Button>
          </div>
        )}

        <TabsContent value={activeTab} className="flex-1 flex flex-col">
          <Card className="flex-1 overflow-hidden">
            <CardContent className="p-0">
              <div className="overflow-auto h-full">
                <Table>
                  <TableHeader className="sticky top-0 bg-white dark:bg-slate-800 z-10">
                    <TableRow>
                      <TableHead className="w-12">
                        <input
                          type="checkbox"
                          checked={selectedOrders.length === filteredOrders.length && filteredOrders.length > 0}
                          onChange={handleSelectAll}
                          className="rounded"
                        />
                      </TableHead>
                      <TableHead>Número de Orden</TableHead>
                      <TableHead>Proveedor</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead>Prioridad</TableHead>
                      <TableHead>Progreso</TableHead>
                      <TableHead>Monto Total</TableHead>
                      <TableHead>Fecha Esperada</TableHead>
                      <TableHead>Seguimiento</TableHead>
                      <TableHead className="w-16">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredOrders.map((order) => (
                      <TableRow
                        key={order.id}
                        className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                          isOverdue(order) || order.status === "overdue" ? "bg-red-50 dark:bg-red-900/10" : ""
                        }`}
                      >
                        <TableCell>
                          <input
                            type="checkbox"
                            checked={selectedOrders.includes(order.id)}
                            onChange={() => handleSelectOrder(order.id)}
                            className="rounded"
                          />
                        </TableCell>
                        <TableCell className="font-mono font-medium">
                          <div>
                            {order.orderNumber}
                            {order.notes && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="ml-2 p-1 h-6 w-6"
                                onClick={() => setShowComments((prev) => ({ ...prev, [order.id]: !prev[order.id] }))}
                              >
                                <MessageSquare className="w-3 h-3" />
                              </Button>
                            )}
                          </div>
                          {showComments[order.id] && order.notes && (
                            <div className="mt-2 p-2 bg-slate-100 dark:bg-slate-700 rounded text-sm">{order.notes}</div>
                          )}
                        </TableCell>
                        <TableCell>
                          <div>
                            <div className="font-medium text-slate-800 dark:text-slate-100">{order.supplier}</div>
                            <div className="text-sm text-slate-600 dark:text-slate-400">{order.supplierContact}</div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-1">
                            {getStatusBadge(order.status)}
                            {(isOverdue(order) || order.status === "overdue") && (
                              <Badge className="bg-red-100 text-red-800 hover:bg-red-100 text-xs">
                                <AlertTriangle className="w-2 h-2 mr-1" />
                                VENCIDA
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>{getPriorityBadge(order.priority)}</TableCell>
                        <TableCell>
                          <div className="space-y-1">
                            <Progress value={getProgressPercentage(order)} className="w-20" />
                            <span className="text-xs text-slate-600">{getProgressPercentage(order)}%</span>
                          </div>
                        </TableCell>
                        <TableCell className="font-mono font-semibold">${order.totalAmount.toLocaleString()}</TableCell>
                        <TableCell className="font-mono text-sm">
                          <div className={isOverdue(order) ? "text-red-600 font-medium" : ""}>
                            {order.expectedDate}
                            {isOverdue(order) && <AlertCircle className="w-4 h-4 inline ml-1" />}
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-sm">
                          {order.trackingNumber ? (
                            <Badge variant="outline" className="cursor-pointer" title="Click para rastrear">
                              {order.trackingNumber}
                            </Badge>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="sm">
                                <MoreHorizontal className="w-4 h-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => handleViewDetails(order)}>
                                <Eye className="w-4 h-4 mr-2" />
                                Ver Detalles
                              </DropdownMenuItem>
                              {order.status === "draft" && (
                                <DropdownMenuItem onClick={() => handleEditOrder(order)}>
                                  <Edit className="w-4 h-4 mr-2" />
                                  Editar
                                </DropdownMenuItem>
                              )}
                              {["in_transit", "confirmed"].includes(order.status) && (
                                <DropdownMenuItem onClick={() => handleReceiveOrder(order)}>
                                  <Package className="w-4 h-4 mr-2" />
                                  Recibir Productos
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem>
                                <Download className="w-4 h-4 mr-2" />
                                Descargar PDF
                              </DropdownMenuItem>
                              <DropdownMenuItem>
                                <RefreshCw className="w-4 h-4 mr-2" />
                                Duplicar Orden
                              </DropdownMenuItem>
                              {!["delivered", "cancelled"].includes(order.status) && (
                                <DropdownMenuItem className="text-red-600">
                                  <X className="w-4 h-4 mr-2" />
                                  Cancelar
                                </DropdownMenuItem>
                              )}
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

      {/* Modales */}
      <PurchaseOrderModal order={selectedOrder} isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />
      <PurchaseOrderDetails order={selectedOrder} isOpen={isDetailsOpen} onClose={() => setIsDetailsOpen(false)} />
      <ReceiveOrderModal
        order={selectedOrder}
        isOpen={isReceiveModalOpen}
        onClose={() => setIsReceiveModalOpen(false)}
      />
    </div>
  )
}
